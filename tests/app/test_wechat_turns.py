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
        if self.mode == "history":
            from deeptutor.services.session.context_builder import HistoryBudgetExceeded

            raise HistoryBudgetExceeded(5000, 2800)
        if self.mode in {"ask", "ask_blank"}:
            # 模型用 ask_user 向学生提了个问题：网页会弹卡片，回合停在那里等回答
            yield StreamEvent(type=StreamEventType.CONTENT, source="chat", content="我先确认一下。")
            yield StreamEvent(
                type=StreamEventType.WAIT_FOR_INPUT,
                source="chat",
                content="1. 题号: 你说的是第几题？" if self.mode == "ask" else "",
                metadata=(
                    {
                        "ask_user": {
                            "questions": [
                                {
                                    "prompt": "你说的是第几题？",
                                    "header": "题号",
                                    "options": [{"label": "第 1 题"}, {"label": "第 2 题"}],
                                }
                            ]
                        }
                    }
                    if self.mode == "ask"
                    else {}
                ),
            )
            await asyncio.sleep(3600)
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
async def test_a_conversation_too_long_for_the_model_says_so(world):
    """最近一轮自己就超出了模型的上下文预算（比如好几张照片）：再试一遍还是一样，要换一段新的。"""
    world.engine.mode = "history"
    outcome = await world.runner.run(job())
    assert outcome.status == "failed" and outcome.code == "history_budget_exceeded"
    assert outcome.retryable is False and outcome.text == ""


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
async def test_a_question_from_the_model_is_the_answer_not_a_five_minute_wait(world):
    """模型用 ask_user 提问时网页弹卡片、回合停着等回答；微信没有卡片，问题就是这一轮的回答。"""
    world.engine.mode = "ask"
    started = time.monotonic()
    outcome = await world.runner.run(job(submission="wx-ask"))
    assert time.monotonic() - started < 4.0  # 不是等到执行器的超时
    assert outcome.status == "ok" and outcome.session_id
    assert outcome.text == "我先确认一下。\n\n你说的是第几题？\n· 第 1 题\n· 第 2 题"
    # 停在卡片上的回合被收掉了，不会一直占着这段对话
    row = await world.store.submission_turn("wx-ask")
    assert row["status"] == "cancelled"
    assert await world.service.coordinator.get_lease(row["id"]) is None


@pytest.mark.asyncio
async def test_the_students_next_message_after_a_question_starts_a_fresh_turn(world):
    world.engine.mode = "ask"
    first = await world.runner.run(job(submission="wx-ask"))
    world.engine.mode = "ok"
    second = await world.runner.run(
        job("第 3 题", submission="wx-answer", session=first.session_id)
    )
    assert second.status == "ok" and second.text == "第一段，第二段。"
    assert second.session_id == first.session_id


def test_the_models_questions_are_laid_out_with_their_options():
    from deeptutor.app.wechat_turns import _ask_text

    one = {
        "metadata": {
            "ask_user": {
                "questions": [
                    {"prompt": "要不要看步骤？", "options": [{"label": "要"}, {"label": "不要"}]}
                ]
            }
        }
    }
    assert _ask_text(one) == "要不要看步骤？\n· 要\n· 不要"
    two = {
        "metadata": {
            "ask_user": {
                "intro": "先确认两件事",
                "questions": [
                    {
                        "prompt": "哪一题？",
                        "multi_select": True,
                        "options": [{"label": "第 1 题"}, {"label": ""}],
                    },
                    {"prompt": "年级？"},
                    {"prompt": "  "},
                ],
            }
        }
    }
    assert _ask_text(two) == "先确认两件事\n\n1. 哪一题？（可以多选）\n· 第 1 题\n2. 年级？"
    # 没有结构化内容时，用事件自带的文字
    assert _ask_text({"content": " 你说的是第几题？ ", "metadata": {}}) == "你说的是第几题？"
    assert _ask_text({"metadata": {"ask_user": "oops"}}) == ""


@pytest.mark.asyncio
async def test_a_question_with_no_words_still_ends_the_turn_with_something_to_say(world):
    from deeptutor.app.wechat_turns import ASK_FALLBACK

    world.engine.mode = "ask_blank"
    outcome = await world.runner.run(job(submission="wx-blank"))
    assert outcome.status == "ok"
    assert outcome.text == f"我先确认一下。\n\n{ASK_FALLBACK}"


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


# ---------------------------------------------------------------------------
# 选模型：学生没有模型选择器，而非管理员的回合必须带一个明确的 llm_selection。
# 网页由页面替学生选；微信这边由执行器选，规则和网页一致。
# ---------------------------------------------------------------------------

STUDENT_ID = "u_" + "1" * 32


def _student():
    from deeptutor.multi_user.models import CurrentUser
    from deeptutor.multi_user.paths import scope_for_user

    return CurrentUser(
        id=STUDENT_ID,
        username="stu",
        role="user",
        scope=scope_for_user(STUDENT_ID, is_admin=False),
    )


def _catalog(models: list[str], active: str) -> dict:
    return {
        "services": {
            "llm": {
                "active_profile_id": "relay",
                "active_model_id": active,
                "profiles": [
                    {
                        "id": "relay",
                        "name": "relay",
                        "binding": "openai",
                        "models": [{"id": m, "name": m, "model": f"real-{m}"} for m in models],
                    }
                ],
            }
        }
    }


def offer(monkeypatch, models: dict[str, bool], *, active: str | None = None) -> list:
    """学生的套餐给这些模型（名字 → 能不能看图）；``active`` 是管理员设的默认模型。

    只换掉「套餐给了哪些模型」这一步，挑选可选项的 ``allowed_llm_options`` 和请求准备里的
    选择校验照常真实执行。返回的列表依次装着回合真正拿去用的选择（执行器激活模型那一步，
    换成了只记录；真实的激活要有完整的套餐账本，由端到端冒烟覆盖）。
    """
    from deeptutor.multi_user import model_access

    catalog = _catalog(list(models), active or next(iter(models), ""))
    rows = {
        "llm": [
            {
                "profile_id": "relay",
                "model_id": model_id,
                "label": model_id,
                "name": model_id,
                "model": model_id,
                "provider": "",
                "profile_name": "relay",
                "source": "plan",
                "available": True,
                "supports_vision": vision,
            }
            for model_id, vision in models.items()
        ]
    }
    monkeypatch.setattr(model_access, "admin_catalog", lambda: catalog)
    monkeypatch.setattr(model_access, "redacted_model_access", lambda user_id=None: rows)
    monkeypatch.setattr(
        "deeptutor.services.config.get_model_catalog_service",
        lambda: SimpleNamespace(load=lambda: catalog),
    )
    # 付费的账号要真的存在、没停用（服务端每次都复查）；这里只让这一个学生「存在」
    record = ("stu", {"role": "user", "preset": "student"})
    monkeypatch.setattr(
        "deeptutor.multi_user.identity.get_user_by_id",
        lambda uid: record if uid == STUDENT_ID else None,
    )
    used: list = []

    def activate(selection):
        used.append(selection)
        return SimpleNamespace(profile_id="relay", model_id=(selection or {}).get("model_id")), None

    monkeypatch.setattr(
        "deeptutor.services.model_selection.runtime.activate_llm_selection", activate
    )
    return used


def choose(*, stored=None, needs_vision=False):
    from deeptutor.app.wechat_turns import choose_student_model
    from deeptutor.multi_user.paths import user_context

    with user_context(_student()):
        return choose_student_model(STUDENT_ID, stored, needs_vision=needs_vision)


def pick(model_id: str) -> dict:
    return {"profile_id": "relay", "model_id": model_id}


def student_runner(world) -> ApplicationTurnRunner:
    """执行器认的是这个（非管理员）学生，而不是其它测试里的管理员。"""
    return ApplicationTurnRunner(
        world.container, timeout_s=5.0, resolve_actor=lambda _sid: _student()
    )


def test_the_admins_default_model_is_used_when_the_plan_offers_it(monkeypatch):
    offer(monkeypatch, {"m1": False, "m2": False}, active="m2")
    assert choose().selection == pick("m2")


def test_the_first_model_is_used_when_the_default_is_not_in_the_plan(monkeypatch):
    offer(monkeypatch, {"m1": False, "m2": False}, active="somewhere-else")
    assert choose().selection == pick("m1")


def test_the_model_a_conversation_used_last_time_is_kept(monkeypatch):
    offer(monkeypatch, {"m1": False, "m2": False}, active="m1")
    assert choose(stored=pick("m2")).selection == pick("m2")


def test_a_model_the_plan_no_longer_offers_is_replaced(monkeypatch):
    offer(monkeypatch, {"m1": False, "m2": False}, active="m2")
    assert choose(stored=pick("renamed")).selection == pick("m2")
    assert choose(stored="garbage").selection == pick("m2")


def test_a_photo_goes_to_a_model_that_can_read_it(monkeypatch):
    offer(monkeypatch, {"text-only": False, "reads": True}, active="text-only")
    assert choose().selection == pick("text-only")
    assert choose(needs_vision=True).selection == pick("reads")
    # 上次用的那个看不了图，这一轮的照片也不会送给它
    assert choose(stored=pick("text-only"), needs_vision=True).selection == pick("reads")


def test_a_photo_with_no_model_that_reads_images_is_declined_before_any_turn(monkeypatch):
    offer(monkeypatch, {"m1": False, "m2": False})
    choice = choose(needs_vision=True)
    assert choice.selection is None and choice.code == "no_vision"


@pytest.mark.parametrize(
    ("status", "code"),
    [("none", "plan_missing"), ("expired", "plan_expired"), ("active", "no_model")],
)
def test_no_model_at_all_says_why(monkeypatch, status, code):
    offer(monkeypatch, {})
    monkeypatch.setattr(
        "deeptutor.services.plans.store.get_plan_store",
        lambda: SimpleNamespace(snapshot=lambda _id: {"status": status}),
    )
    choice = choose()
    assert choice.selection is None and choice.code == code


def test_an_admin_turn_needs_no_selection(monkeypatch):
    from deeptutor.app.wechat_turns import ModelChoice, choose_student_model

    offer(monkeypatch, {})
    # 管理员的回合服务端用默认配置，这里不替他选，也不拒绝
    assert choose_student_model(STUDENT_ID, None, needs_vision=False) == ModelChoice()


@pytest.mark.asyncio
async def test_a_student_turn_gets_past_the_servers_model_gate(world, monkeypatch):
    """网页由页面带上模型；微信不带就会被服务端拒绝（「Select a model included in your active plan」）。
    这里用真的请求准备（它的模型闸门不换成假的），确认执行器带的选择能过闸。"""
    used = offer(monkeypatch, {"m1": False, "m2": True}, active="m2")
    runner = student_runner(world)
    outcome = await runner.run(job(submission="wx-gate"))
    assert outcome.status == "ok" and outcome.text == "第一段，第二段。"
    assert used == [pick("m2")]
    # 选择记在这段对话上：下一轮接着用
    session = await world.store.get_session(outcome.session_id)
    assert session["preferences"]["llm_selection"] == pick("m2")


@pytest.mark.asyncio
async def test_a_student_turn_carries_the_learning_notes_and_an_admin_turn_does_not(
    world, monkeypatch
):
    """网页、微信都走同一个执行器：学生不用勾选，AI 记下的学习情况每轮都带上。"""
    from deeptutor.services.student_memory import prompt, store

    offer(monkeypatch, {"m1": False})
    note = store.Note(1, "weak_point", "数学", "移项忘了变号", "weak", 1, 0.0, 0.0)
    asked_for = []
    monkeypatch.setattr(
        prompt, "current_notes", lambda student_id, _now: asked_for.append(student_id) or (note,)
    )
    await student_runner(world).run(job(submission="wx-notes"))
    await world.runner.run(job(submission="wx-admin"))
    student_turn, admin_turn = world.engine.contexts
    assert "移项忘了变号" in student_turn.memory_context
    assert asked_for == [STUDENT_ID]
    assert admin_turn.memory_context == ""


@pytest.mark.asyncio
async def test_a_follow_up_stays_on_the_conversations_model(world, monkeypatch):
    used = offer(monkeypatch, {"m1": False, "m2": False}, active="m1")
    runner = student_runner(world)
    first = await runner.run(job(submission="wx-1"))
    assert used == [pick("m1")]
    # 管理员之后把默认模型改成了 m2：这段对话仍然用它开始时的那个
    used_later = offer(monkeypatch, {"m1": False, "m2": False}, active="m2")
    second = await runner.run(job("再讲一遍", submission="wx-2", session=first.session_id))
    assert second.status == "ok" and second.session_id == first.session_id
    assert used_later == [pick("m1")]


@pytest.mark.asyncio
async def test_a_photo_turn_runs_on_the_model_that_reads_images(world, monkeypatch):
    used = offer(monkeypatch, {"text-only": False, "reads": True}, active="text-only")
    runner = student_runner(world)
    picture = TurnImage(data=b"\xff\xd8\xff\xe0jpeg", mime="image/jpeg", filename="wechat-1.jpg")
    outcome = await runner.run(job(images=[picture]))
    assert outcome.status == "ok"
    assert used == [pick("reads")]


@pytest.mark.asyncio
async def test_a_photo_the_plan_cannot_read_starts_no_turn(world, monkeypatch):
    offer(monkeypatch, {"m1": False})
    runner = student_runner(world)
    picture = TurnImage(data=b"\xff\xd8\xff\xe0jpeg", mime="image/jpeg", filename="wechat-1.jpg")
    outcome = await runner.run(job(images=[picture]))
    assert (outcome.status, outcome.code) == ("plan", "no_vision")
    assert world.engine.contexts == []
    # 同一个学生接着发文字没问题
    again = await runner.run(job(submission="wx-2"))
    assert again.status == "ok"


@pytest.mark.asyncio
async def test_a_student_with_no_model_gets_the_reason_and_no_turn(world, monkeypatch):
    offer(monkeypatch, {})
    monkeypatch.setattr(
        "deeptutor.services.plans.store.get_plan_store",
        lambda: SimpleNamespace(snapshot=lambda _id: {"status": "expired"}),
    )
    runner = student_runner(world)
    outcome = await runner.run(job())
    assert (outcome.status, outcome.code) == ("plan", "plan_expired")
    assert world.engine.contexts == []
