from __future__ import annotations

import asyncio
from contextlib import contextmanager
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from deeptutor.api.routers import _llm_ws_gate as gate
from deeptutor.api.routers import auth, question, quiz_judge
from deeptutor.multi_user.models import LOCAL_ADMIN_ID
from deeptutor.services.plans.access import BillingIdentity, PlanAccessError


def _identity(*, admin: bool) -> BillingIdentity:
    return BillingIdentity(
        LOCAL_ADMIN_ID if admin else "student-1",
        "ws-operation",
        "ws-execution",
        "test",
        admin,
    )


def test_student_without_plan_is_rejected_before_model_resolution(monkeypatch):
    from deeptutor.multi_user import identity as accounts

    identity = _identity(admin=False)
    # 付费账号必须真实存在且没被停用（require_billing_account_active）：这里放一个正常的学生账号，
    # 让请求走到「没有可选的套餐模型」这一步，而不是先卡在账号不存在。
    monkeypatch.setattr(
        accounts,
        "get_user_by_id",
        lambda user_id: ("student", {"id": user_id, "role": "user", "disabled": False}),
    )
    activated = []
    monkeypatch.setattr(gate, "capture_billing_identity", lambda *_args, **_kwargs: identity)
    monkeypatch.setattr(gate, "allowed_llm_options", lambda: {"active": None, "options": []})
    monkeypatch.setattr(
        gate,
        "activate_llm_selection",
        lambda selection: activated.append(selection),
    )

    with pytest.raises(PlanAccessError) as caught:
        with gate.llm_ws_billing_scope(operation_id="op", source="question_ws", selection=None):
            pytest.fail("an account without a plan must not enter the LLM scope")

    assert caught.value.code == "model_selection_missing"
    assert activated == []


def test_student_uses_only_the_authorized_plan_selection(monkeypatch):
    identity = _identity(admin=False)
    selected = {"profile_id": "plan-profile", "model_id": "plan-model"}
    activated = []
    reset = []
    monkeypatch.setattr(gate, "capture_billing_identity", lambda *_args, **_kwargs: identity)
    monkeypatch.setattr(
        gate, "apply_allowed_llm_selection", lambda value: (activated.append(value), value)[1]
    )
    monkeypatch.setattr(
        gate, "activate_llm_selection", lambda value: (SimpleNamespace(model="plan-model"), "token")
    )
    monkeypatch.setattr(gate, "reset_llm_selection", lambda token: reset.append(token))

    with gate.llm_ws_billing_scope(
        operation_id="op", source="quiz_judge_ws", selection=selected
    ) as scoped:
        assert scoped is identity

    assert activated == [selected]
    assert reset == ["token"]


def test_admin_keeps_global_configuration(monkeypatch):
    identity = _identity(admin=True)
    selections = []
    monkeypatch.setattr(gate, "capture_billing_identity", lambda *_args, **_kwargs: identity)
    monkeypatch.setattr(
        gate,
        "activate_llm_selection",
        lambda value: (selections.append(value), (SimpleNamespace(), "token"))[1],
    )
    monkeypatch.setattr(gate, "reset_llm_selection", lambda _token: None)

    with gate.llm_ws_billing_scope(
        operation_id="op", source="question_ws", selection={"profile_id": "ignored"}
    ) as scoped:
        assert scoped.is_admin is True

    assert selections == [None]


class _Socket:
    def __init__(self, payload):
        self.payload = payload
        self.sent: list[dict] = []
        self.closed = False
        self.accepted = False

    async def accept(self):
        self.accepted = True

    async def receive_json(self):
        return self.payload

    async def send_json(self, payload):
        self.sent.append(payload)

    async def close(self):
        self.closed = True


def _raising_scope(code: str):
    @contextmanager
    def scope(**_kwargs):
        raise PlanAccessError(code, "blocked before provider")
        yield  # pragma: no cover

    return scope


def _allow_scope():
    @contextmanager
    def scope(**_kwargs):
        yield _identity(admin=True)

    return scope


@pytest.mark.asyncio
async def test_quiz_student_denial_has_no_started_frame_or_llm_call(monkeypatch):
    token = object()
    monkeypatch.setattr(auth, "ws_require_auth", lambda _ws: _async_value(token))
    reset = MagicMock()
    monkeypatch.setattr("deeptutor.multi_user.context.reset_current_user", reset)
    monkeypatch.setattr(quiz_judge, "llm_ws_billing_scope", _raising_scope("model_forbidden"))
    called = []

    async def fake_stream(**_kwargs):
        called.append(True)
        yield "should not run"

    monkeypatch.setattr(quiz_judge, "llm_stream", fake_stream)
    socket = _Socket({"question": "2+2?", "user_answer": "4"})

    await quiz_judge.websocket_quiz_judge(socket)

    assert socket.sent == [
        {"type": "error", "code": "model_forbidden", "content": "blocked before provider"}
    ]
    assert socket.closed is True
    assert called == []
    reset.assert_called_once_with(token)


@pytest.mark.asyncio
async def test_quiz_admin_success_keeps_existing_stream_path(monkeypatch):
    token = object()
    monkeypatch.setattr(auth, "ws_require_auth", lambda _ws: _async_value(token))
    reset = MagicMock()
    monkeypatch.setattr("deeptutor.multi_user.context.reset_current_user", reset)
    monkeypatch.setattr(quiz_judge, "llm_ws_billing_scope", _allow_scope())

    async def fake_stream(**_kwargs):
        yield "ok"

    monkeypatch.setattr(quiz_judge, "llm_stream", fake_stream)
    socket = _Socket({"question": "2+2?", "user_answer": "4"})

    await quiz_judge.websocket_quiz_judge(socket)

    # 官方 v1.7.5 起在 done 之前补发一条结构化判定帧
    assert [frame["type"] for frame in socket.sent] == ["started", "text", "verdict", "done"]
    assert socket.closed is True
    reset.assert_called_once_with(token)


@pytest.mark.asyncio
async def test_question_student_denial_happens_before_task_or_output(monkeypatch, tmp_path):
    token = object()
    monkeypatch.setattr(auth, "ws_require_auth", lambda _ws: _async_value(token))
    reset = MagicMock()
    monkeypatch.setattr("deeptutor.multi_user.context.reset_current_user", reset)
    monkeypatch.setattr(question, "_llm_ws_scope", _raising_scope("admission_insufficient"))
    task_manager = MagicMock()
    monkeypatch.setattr(question.TaskIDManager, "get_instance", lambda: task_manager)
    monkeypatch.setattr(
        question,
        "get_path_service",
        lambda: (_ for _ in ()).throw(AssertionError("output path must not be touched")),
    )
    socket = _Socket({"requirement": {"knowledge_point": "fractions"}})

    await question.websocket_question_generate(socket)

    assert socket.sent == [
        {"type": "error", "code": "admission_insufficient", "content": "blocked before provider"}
    ]
    assert socket.closed is True
    task_manager.generate_task_id.assert_not_called()
    reset.assert_called_once_with(token)


@pytest.mark.asyncio
async def test_question_admin_success_reaches_coordinator(monkeypatch, tmp_path):
    token = object()
    monkeypatch.setattr(auth, "ws_require_auth", lambda _ws: _async_value(token))
    reset = MagicMock()
    monkeypatch.setattr("deeptutor.multi_user.context.reset_current_user", reset)
    monkeypatch.setattr(question, "_llm_ws_scope", _allow_scope())
    manager = SimpleNamespace(
        generate_task_id=lambda *_args: "task-1",
        update_task_status=MagicMock(),
    )
    monkeypatch.setattr(question.TaskIDManager, "get_instance", lambda: manager)
    monkeypatch.setattr(
        question,
        "get_path_service",
        lambda: SimpleNamespace(get_question_batch_dir=lambda _task: tmp_path),
    )
    monkeypatch.setattr(question, "get_response_language", lambda **_kwargs: "en")
    monkeypatch.setattr(
        "deeptutor.services.llm.config.get_llm_config",
        lambda: SimpleNamespace(api_key="key", base_url="http://offline", api_version=None),
    )

    class Coordinator:
        def __init__(self, **_kwargs):
            self.callback = None

        def set_ws_callback(self, callback):
            self.callback = callback

        async def generate_from_topic(self, **_kwargs):
            return {"success": True, "completed": 1, "failed": 0}

    monkeypatch.setattr("deeptutor.agents.question.AgentCoordinator", Coordinator)
    socket = _Socket({"requirement": {"knowledge_point": "fractions"}, "count": 1})

    await question.websocket_question_generate(socket)

    frame_types = [frame["type"] for frame in socket.sent]
    assert set(frame_types) <= {
        "task_id",
        "status",
        "process_log",
        "batch_summary",
        "complete",
    }
    required_types = ["task_id", "status", "batch_summary", "complete"]
    assert [frame_types.index(frame_type) for frame_type in required_types] == sorted(
        frame_types.index(frame_type) for frame_type in required_types
    )
    assert manager.update_task_status.call_args.args[:2] == ("task-1", "completed")
    assert socket.closed is True
    reset.assert_called_once_with(token)


async def _async_value(value):
    return value
