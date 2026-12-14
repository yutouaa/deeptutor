"""微信机器人的回合执行器：以学生身份起一个真的聊天回合，取回答，把各种失败整理成网关能用的结果。

回合本身（排队、存储、重放、取消）用真的 ``TurnApplicationService``，只有「模型那一步」换成脚本化的假引擎。
"""

from __future__ import annotations

import asyncio
import time
from types import SimpleNamespace

import pytest
import pytest_asyncio

from deeptutor.app.service import TurnApplicationService
from deeptutor.app.wechat_turns import ApplicationTurnRunner
from deeptutor.core.stream import StreamEvent, StreamEventType
from deeptutor.multi_user.paths import local_admin_user
from deeptutor.runtime.coordination import MemoryCoordinator
from deeptutor.services.plans.access import PlanAccessError
from deeptutor.services.session.sqlite_store import SQLiteSessionStore
from deeptutor.services.session.turn_runtime import TurnRuntimeManager
from deeptutor.services.wechat.turns import TurnImage, TurnJob


class _ContextBuilder:
    def __init__(self, *_args, **_kwargs) -> None:
        pass

    async def build(self, **_kwargs):
        return SimpleNamespace(
            conversation_history=[],
            conversation_summary="",
            context_text="",
            token_count=0,
            budget=0,
        )


class _Engine:
    """模型那一步：按 ``mode`` 给答案或报错，并记下收到的 context。"""

    def __init__(self) -> None:
        self.mode = "ok"
        self.contexts: list = []

    async def execute(self, context):
        self.contexts.append(context)
        if self.mode == "hang":
            await asyncio.sleep(3600)
        if self.mode == "plan":
            raise PlanAccessError(
                "admission_insufficient", "Normal and add-on points cannot reserve"
            )
        if self.mode == "image_limit":
            raise PlanAccessError("image_limit", "一次最多 4 张图片。")
        if self.mode == "partial":
            error = PlanAccessError("ledger_unavailable", "controlled settlement failure")
            error.partial_text = "先设未知数 x，"
            raise error
        if self.mode == "crash":
            raise RuntimeError("boom")
        yield StreamEvent(
            type=StreamEventType.CONTENT,
            source="chat",
            content="（思考过程，不该出现在回答里）",
            metadata={"call_id": "c-think", "call_kind": "llm_reasoning"},
        )
        yield StreamEvent(type=StreamEventType.CONTENT, source="chat", content="第一段，")
        yield StreamEvent(type=StreamEventType.CONTENT, source="chat", content="第二段。")
        yield StreamEvent(type=StreamEventType.DONE, source="chat")


@pytest_asyncio.fixture
async def world(tmp_path, monkeypatch):
    monkeypatch.setenv("DEEPTUTOR_HOME", str(tmp_path))
    from deeptutor.services.path_service import PathService

    monkeypatch.setattr(PathService, "_instance", PathService(workspace_root=tmp_path / "data"))
    monkeypatch.setattr("deeptutor.services.llm.config.get_llm_config", lambda: SimpleNamespace())
    monkeypatch.setattr(
        "deeptutor.services.session.context_builder.ContextBuilder", _ContextBuilder
    )

    async def noop(*_args, **_kwargs):
        pass

    monkeypatch.setattr(
        "deeptutor.services.memory.get_memory_store", lambda: SimpleNamespace(emit=noop)
    )
    from deeptutor.services.session.turns.title_service import SessionTitleService

    monkeypatch.setattr(SessionTitleService, "_maybe_generate_session_title", noop)

    store = SQLiteSessionStore(tmp_path / "wechat.db")
    coordinator = MemoryCoordinator(lease_ttl_seconds=30)
    engine = _Engine()
    runtime = TurnRuntimeManager(store, coordinator=coordinator, owner_id="w", turn_engine=engine)
    service = TurnApplicationService(
        SimpleNamespace(get=lambda: store), SimpleNamespace(get=lambda _s: runtime), coordinator
    )
    container = SimpleNamespace(turns=service, store_provider=SimpleNamespace(get=lambda: store))
    w = SimpleNamespace(store=store, engine=engine, service=service, container=container)
    w.runner = ApplicationTurnRunner(
        container, timeout_s=5.0, resolve_actor=lambda _sid: local_admin_user()
    )
    yield w
    await runtime.close(drain_timeout_seconds=2.0)


def job(text="2+2 等于几？", submission="wx-1", session="", images=()) -> TurnJob:
    return TurnJob(
        student_id="u_" + "1" * 32,
        text=text,
        submission_id=submission,
        session_id=session,
        images=tuple(images),
    )


@pytest.mark.asyncio
async def test_a_turn_runs_and_the_answer_comes_back_without_the_thinking(world):
    outcome = await world.runner.run(job())
    assert outcome.status == "ok"
    assert outcome.text == "第一段，第二段。"
    assert outcome.session_id
    [context] = world.engine.contexts
    assert context.user_message == "2+2 等于几？"
    assert context.language == "zh"


@pytest.mark.asyncio
async def test_the_answer_is_stored_in_the_students_own_conversation(world):
    outcome = await world.runner.run(job())
    rows = await world.store.get_messages(outcome.session_id)
    assert [(r["role"], r["content"]) for r in rows] == [
        ("user", "2+2 等于几？"),
        ("assistant", "第一段，第二段。"),
    ]


@pytest.mark.asyncio
async def test_the_same_wechat_message_is_never_run_twice(world):
    first = await world.runner.run(job(submission="wx-same"))
    again = await world.runner.run(job(submission="wx-same"))
    assert len(world.engine.contexts) == 1
    assert again.status == "ok" and again.text == first.text
    assert again.session_id == first.session_id


@pytest.mark.asyncio
async def test_a_follow_up_continues_the_conversation(world):
    first = await world.runner.run(job(submission="wx-1"))
    second = await world.runner.run(job("再讲一遍", submission="wx-2", session=first.session_id))
    assert second.session_id == first.session_id
    assert len(await world.store.get_messages(first.session_id)) == 4


@pytest.mark.asyncio
async def test_a_follow_up_right_after_an_answer_does_not_collide_with_the_finishing_turn(
    world, monkeypatch
):
    """回答（DONE）发出之后，回合还要收尾、放掉这段对话的租约。学生连发两条消息时，
    第二条紧接着在同一段对话里起回合，不能撞上还没放掉的租约（那样要白等好几秒，甚至失败）。"""
    coordinator = world.service.coordinator
    release = coordinator.release_turn

    async def slow_release(lease):
        await asyncio.sleep(0.4)  # 回答已经出去了，回合还在收尾
        return await release(lease)

    monkeypatch.setattr(coordinator, "release_turn", slow_release)
    first = await world.runner.run(job(submission="wx-1"))
    started = time.monotonic()
    second = await world.runner.run(job("再讲一遍", submission="wx-2", session=first.session_id))
    assert second.status == "ok" and second.session_id == first.session_id
    assert time.monotonic() - started < 2.5
    assert len(await world.store.get_messages(first.session_id)) == 4


@pytest.mark.asyncio
async def test_a_deleted_conversation_is_replaced_by_a_new_one(world):
    outcome = await world.runner.run(job(session="s_gone", submission="wx-1"))
    assert outcome.status == "ok" and outcome.session_id not in ("", "s_gone")


@pytest.mark.asyncio
async def test_photos_reach_the_turn_as_image_attachments(world):
    picture = TurnImage(data=b"\xff\xd8\xff\xe0jpeg", mime="image/jpeg", filename="wechat-1.jpg")
    await world.runner.run(job(images=[picture]))
    [attachment] = world.engine.contexts[0].attachments
    assert (attachment.type, attachment.filename, attachment.mime_type) == (
        "image",
        "wechat-1.jpg",
        "image/jpeg",
    )
    import base64

    assert base64.b64decode(attachment.base64) == picture.data


@pytest.mark.asyncio
async def test_an_account_that_is_gone_starts_no_turn(world):
    world.runner = ApplicationTurnRunner(world.container, resolve_actor=lambda _sid: None)
    outcome = await world.runner.run(job())
    assert outcome.status == "gone" and world.engine.contexts == []


@pytest.mark.asyncio
async def test_a_plan_refusal_carries_the_code_not_the_internal_sentence(world):
    world.engine.mode = "plan"
    outcome = await world.runner.run(job())
    assert outcome.status == "plan" and outcome.code == "admission_insufficient"
    assert outcome.text == ""


@pytest.mark.asyncio
async def test_a_server_written_refusal_keeps_its_student_ready_text(world):
    world.engine.mode = "image_limit"
    outcome = await world.runner.run(job())
    assert outcome.status == "plan" and outcome.code == "image_limit"
    assert outcome.detail == "一次最多 4 张图片。"


@pytest.mark.asyncio
async def test_a_half_written_answer_comes_back_as_a_failure_with_the_text(world):
    world.engine.mode = "partial"
    outcome = await world.runner.run(job())
    assert outcome.status == "plan" and outcome.code == "ledger_unavailable"
    # 回合失败时已经写出的半截答案不会被丢掉（交给网页重试，机器人也不吞）
    rows = await world.store.get_messages(outcome.session_id)
    assert rows[-1]["content"] == "先设未知数 x，"


@pytest.mark.asyncio
async def test_a_crash_inside_the_turn_is_a_plain_failure(world):
    world.engine.mode = "crash"
    outcome = await world.runner.run(job())
    assert outcome.status == "failed" and outcome.text == ""
    assert isinstance(outcome.retryable, bool)


@pytest.mark.asyncio
async def test_a_turn_that_takes_too_long_is_stopped(world):
    world.engine.mode = "hang"
    world.runner = ApplicationTurnRunner(
        world.container, timeout_s=0.5, resolve_actor=lambda _sid: local_admin_user()
    )
    outcome = await world.runner.run(job(submission="wx-slow"))
    assert outcome.status == "timeout" and outcome.session_id
    row = await world.store.submission_turn("wx-slow")
    for _ in range(100):
        if row["status"] == "cancelled":
            break
        await asyncio.sleep(0.05)
        row = await world.store.submission_turn("wx-slow")
    assert row["status"] == "cancelled"


@pytest.mark.asyncio
async def test_stopping_the_gateway_leaves_a_running_turn_alone(world):
    world.engine.mode = "hang"
    task = asyncio.create_task(world.runner.run(job(submission="wx-live")))
    for _ in range(100):
        if world.engine.contexts:
            break
        await asyncio.sleep(0.02)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    row = await world.store.submission_turn("wx-live")
    assert row["status"] in {"queued", "running"}  # 回合不归网关管，重启后同一提交号接着等
