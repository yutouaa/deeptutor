"""学生微信机器人：配对、命令、提问、各种失败怎么说、发不出去时怎么补。

微信一侧用假 iLink 服务，聊天回合用假的执行器：这里只检查机器人这一层说了什么、该不该去问模型。
"""

from __future__ import annotations

import asyncio
import io
import json
import time

from PIL import Image
import pytest

from deeptutor.multi_user import wechat_bindings as store
from deeptutor.multi_user.identity import save_user
from deeptutor.services.wechat import messages
from deeptutor.services.wechat.common import BotGone
from deeptutor.services.wechat.ilink import ILinkClient, ILinkSessionExpired
from deeptutor.services.wechat.outbound import Outbound
from deeptutor.services.wechat.quota import QuotaSummary
from deeptutor.services.wechat.student_bot import (
    SESSION_IDLE_S,
    StudentBotHandler,
    parse_command,
    submission_id,
)
from deeptutor.services.wechat.turns import TurnOutcome
from tests.services.wechat.fake_ilink import FakeILink
from tests.services.wechat.fake_runner import FakeRunner

OWNER = "wx-owner-1"


def _jpeg() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (64, 48), (240, 240, 240)).save(buffer, format="JPEG")
    return buffer.getvalue()


JPEG_BYTES = _jpeg()


class Clock:
    """靠近真实时间的可拨动时钟（机器人记录里的过期判断用的是真实时间）。"""

    def __init__(self) -> None:
        self.now = time.time()

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


class World:
    def __init__(self) -> None:
        save_user("boss", "not-a-real-hash", role="admin")  # 第一个账号总会被当成管理员
        self.student = save_user("stu", "not-a-real-hash", preset="student")["id"]
        self.fake = FakeILink()
        self.client = ILinkClient(http=self.fake.client(), send_retry_delays_s=(0, 0))
        self.clock = Clock()
        self.runner = FakeRunner()
        store.set_enabled(True)

    def make_bot(self, *, active: bool = True, pair_code: str = "4821", created_at=None):
        self.remote = self.fake.new_bot(OWNER)
        bot = store.create_bot(
            student_id=self.student,
            role=store.ROLE_STUDENT,
            token=self.remote.token,
            ilink_bot_id=self.remote.bot_id,
            owner_id=OWNER,
            base_url="https://ilinkai.weixin.qq.com/",
            pair_code=pair_code,
            now=created_at,
        )
        if active:
            bot = store.activate_bot(bot.id)
        self.bot = bot
        self.state = store.load_runtime_state(bot.id)
        self.outbound = Outbound(self.client, bot, self.state, clock=self.clock)
        self.handler = StudentBotHandler(
            client=self.client,
            bot=bot,
            state=self.state,
            outbound=self.outbound,
            runner=self.runner,
            clock=self.clock,
        )
        return bot

    async def receive(self, message: dict) -> dict:
        """一条消息到了：网关会先记下 context_token，再交给处理器。"""
        self.outbound.note_inbound(message["from_user_id"], message["context_token"])
        await self.handler.handle(message)
        return message

    async def say(self, text: str, **kwargs) -> dict:
        return await self.receive(self.fake.inject_text(self.remote, text, **kwargs))

    def replies(self) -> list[str]:
        return self.remote.texts()


@pytest.fixture
def world(mu_isolated_root):
    return World()


def audit_actions(root) -> list[str]:
    path = root / "data" / "system" / "audit" / "usage.jsonl"
    if not path.exists():
        return []
    return [json.loads(line)["action"] for line in path.read_text(encoding="utf-8").splitlines()]


# ---------------------------------------------------------------------------
# 配对
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_a_new_bot_only_listens_for_the_pairing_code(world):
    world.make_bot(active=False)
    await world.say("你好，帮我做一道题")
    assert world.replies() == [messages.PAIR_PROMPT]
    assert world.runner.jobs == []
    assert store.get_bot(world.bot.id).pair_attempts == 0  # 不是 4 位数字，不算输错


@pytest.mark.asyncio
async def test_the_right_code_turns_the_bot_on_and_says_welcome(world, mu_isolated_root):
    world.make_bot(active=False)
    await world.say("4821")
    assert world.replies() == [messages.WELCOME]
    after = store.get_bot(world.bot.id)
    assert after.state == store.STATE_ACTIVE and after.pair_code == ""
    assert "wechat_activated" in audit_actions(mu_isolated_root)
    assert world.runner.jobs == []


@pytest.mark.asyncio
async def test_full_width_digits_and_spaces_still_count(world):
    world.make_bot(active=False)
    await world.say(" ４８２１ ")
    assert store.get_bot(world.bot.id).state == store.STATE_ACTIVE


@pytest.mark.asyncio
async def test_a_wrong_code_says_how_many_tries_are_left(world):
    world.make_bot(active=False)
    await world.say("0000")
    assert world.replies() == [messages.pair_wrong(4)]
    assert store.get_bot(world.bot.id).pair_attempts == 1
    await world.say("4821")  # 之后输对仍然成功
    assert store.get_bot(world.bot.id).state == store.STATE_ACTIVE


@pytest.mark.asyncio
async def test_five_wrong_codes_remove_the_bot(world, mu_isolated_root):
    world.make_bot(active=False)
    for _ in range(4):
        await world.say("1111")
    with pytest.raises(BotGone) as gone:
        await world.say("2222")
    assert gone.value.reason == "pair-locked"
    assert world.replies()[-1] == messages.PAIR_LOCKED
    assert store.get_bot(world.bot.id) is None
    assert "wechat_pair_locked" in audit_actions(mu_isolated_root)


@pytest.mark.asyncio
async def test_an_expired_code_is_refused_even_when_right(world):
    world.make_bot(active=False, created_at=time.time() - 9 * 60)
    world.clock.advance(120)
    with pytest.raises(BotGone) as gone:
        await world.say("4821")
    assert gone.value.reason == "pair-expired"
    assert world.replies() == [messages.PAIR_EXPIRED]
    assert store.get_bot(world.bot.id).state == store.STATE_PENDING


@pytest.mark.asyncio
async def test_a_bot_with_no_code_on_record_never_pairs(world):
    world.make_bot(active=False, pair_code="")
    store.update_bot(world.bot.id, pair_code="")
    await world.say("0000")
    await world.say("1234")
    assert store.get_bot(world.bot.id).state == store.STATE_PENDING


@pytest.mark.asyncio
async def test_a_removed_bot_stops_handling(world):
    world.make_bot()
    store.remove_bot(world.bot.id)
    with pytest.raises(BotGone) as gone:
        await world.say("题目")
    assert gone.value.reason == "removed"
    assert world.runner.jobs == []


@pytest.mark.asyncio
async def test_a_bot_that_needs_a_rescan_does_not_answer(world):
    world.make_bot()
    store.mark_needs_rescan(world.bot.id)
    with pytest.raises(BotGone):
        await world.say("题目")
    assert world.runner.jobs == []


# ---------------------------------------------------------------------------
# 命令
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("/新对话", "new"),
        ("/新话题", "new"),
        ("/new", "new"),
        ("/NEW", "new"),
        ("／新对话", "new"),  # 全角斜杠
        ("/ 额度", "quota"),
        ("/quota", "quota"),
        ("/帮助", "help"),
        ("/help", "help"),
        ("帮助", "help"),  # 不带斜杠、整条就是这个词
        ("额度", "quota"),
        ("新对话", "new"),
        ("/乱七八糟", "unknown"),
        ("/x", "unknown"),
        ("/", None),
        ("帮助我做这道题", None),
        ("/3+4=?", None),
        ("/ 解方程 x+1=2", None),
        ("今天的额度怎么算", None),
        ("", None),
    ],
)
def test_command_words(text, expected):
    assert parse_command(text) == expected


@pytest.mark.asyncio
async def test_help_and_unknown_commands_never_reach_the_model(world):
    world.make_bot()
    await world.say("/帮助")
    await world.say("/不认识")
    assert world.replies() == [messages.HELP, messages.UNKNOWN_COMMAND]
    assert world.runner.jobs == []


@pytest.mark.asyncio
async def test_the_quota_command_reports_percentages(world, monkeypatch):
    world.make_bot()
    summary = QuotaSummary(state="ok", plan_name="月卡", total_percent=70, week_percent=55)
    monkeypatch.setattr(
        "deeptutor.services.wechat.student_bot.quota.current_summary", lambda _: summary
    )
    await world.say("/额度")
    assert world.replies() == [messages.quota_text(summary)]
    assert "70%" in world.replies()[0] and "55%" in world.replies()[0]
    assert world.runner.jobs == []


@pytest.mark.asyncio
async def test_a_command_with_an_image_is_a_question(world):
    world.make_bot()
    await world.receive(world.fake.inject_image(world.remote, JPEG_BYTES, text="/帮助"))
    assert len(world.runner.jobs) == 1


# ---------------------------------------------------------------------------
# 提问
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_a_question_goes_to_the_model_as_the_student_and_the_answer_comes_back(world):
    world.make_bot()
    message = await world.say("2+2 等于几？")
    [job] = world.runner.jobs
    assert job.student_id == world.student
    assert job.text == "2+2 等于几？"
    assert job.images == () and job.session_id == ""
    assert job.submission_id == submission_id(world.bot.id, message["message_id"])
    assert world.replies() == ["答案是 4。"]  # Markdown 星号已经去掉


@pytest.mark.asyncio
async def test_the_question_text_is_passed_on_exactly_as_typed(world):
    """全角标点、上标、分数这些在数学题里有意义，不能被「规范化」改掉。"""
    world.make_bot()
    question = "解 x² + 2x − 3 ≤ 0，答案写成 ½ 的倍数；（注意）１２３４"
    await world.say(question)
    assert world.runner.jobs[0].text == question


@pytest.mark.asyncio
async def test_a_voice_message_is_asked_by_its_transcript(world):
    world.make_bot()
    await world.receive(world.fake.inject_voice(world.remote, "三角形内角和是多少"))
    assert world.runner.jobs[0].text == "三角形内角和是多少"


@pytest.mark.asyncio
async def test_a_voice_message_without_a_transcript_asks_to_repeat(world):
    world.make_bot()
    await world.receive(world.fake.inject(world.remote, [{"type": 3, "voice_item": {}}]))
    assert world.replies() == [messages.VOICE_EMPTY]
    assert world.runner.jobs == []


@pytest.mark.asyncio
async def test_files_and_videos_are_declined_and_empty_messages_ignored(world):
    world.make_bot()
    await world.receive(world.fake.inject(world.remote, [{"type": 4, "file_item": {}}]))
    await world.receive(world.fake.inject(world.remote, [{"type": 5, "video_item": {}}]))
    assert world.replies() == [messages.UNSUPPORTED, messages.UNSUPPORTED]
    await world.receive(world.fake.inject(world.remote, []))
    await world.receive(world.fake.inject(world.remote, [{"type": 99}]))
    assert len(world.replies()) == 2
    assert world.runner.jobs == []


@pytest.mark.asyncio
async def test_a_photo_without_words_gets_a_default_request(world):
    world.make_bot()
    await world.receive(world.fake.inject_image(world.remote, JPEG_BYTES))
    [job] = world.runner.jobs
    assert job.text == messages.DEFAULT_IMAGE_PROMPT
    assert len(job.images) == 1 and job.images[0].mime == "image/jpeg"


@pytest.mark.asyncio
async def test_a_photo_with_a_caption_keeps_the_caption(world):
    world.make_bot()
    await world.receive(world.fake.inject_image(world.remote, JPEG_BYTES, text="第 3 题怎么做"))
    [job] = world.runner.jobs
    assert job.text == "第 3 题怎么做" and len(job.images) == 1


@pytest.mark.asyncio
async def test_only_four_photos_are_read_and_the_student_is_told(world):
    world.make_bot()
    items = [{"type": 2, "image_item": world.fake.add_image(JPEG_BYTES)} for _ in range(6)]
    await world.receive(world.fake.inject(world.remote, items))
    [job] = world.runner.jobs
    assert len(job.images) == messages.MAX_IMAGES
    assert world.replies()[0].startswith(messages.IMAGE_LIMIT_NOTE)


@pytest.mark.asyncio
async def test_a_broken_photo_is_reported_and_the_rest_still_go(world):
    world.make_bot()
    good = world.fake.add_image(JPEG_BYTES)
    broken = world.fake.add_image(b"definitely not an image at all" * 4)
    items = [{"type": 2, "image_item": good}, {"type": 2, "image_item": broken}]
    await world.receive(world.fake.inject(world.remote, items))
    assert len(world.runner.jobs[0].images) == 1
    assert messages.images_partly_failed(1) in world.replies()[0]


@pytest.mark.asyncio
async def test_only_a_broken_photo_and_no_words_does_not_ask_the_model(world):
    world.make_bot()
    broken = world.fake.add_image(b"definitely not an image at all" * 4)
    await world.receive(world.fake.inject(world.remote, [{"type": 2, "image_item": broken}]))
    assert world.replies() == [messages.IMAGE_FAILED]
    assert world.runner.jobs == []


@pytest.mark.asyncio
async def test_overlong_text_is_cut_before_it_reaches_the_model(world):
    from deeptutor.services.wechat.student_bot import MAX_INPUT_CHARS

    world.make_bot()
    await world.say("题" * (MAX_INPUT_CHARS + 500))
    assert len(world.runner.jobs[0].text) == MAX_INPUT_CHARS


# ---------------------------------------------------------------------------
# 对话的连续
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_follow_up_questions_continue_the_same_conversation(world):
    world.make_bot()
    await world.say("第一问")
    world.clock.advance(60)
    await world.say("第二问")
    assert [job.session_id for job in world.runner.jobs] == ["", "sess-1"]


@pytest.mark.asyncio
async def test_a_long_silence_starts_a_new_conversation(world):
    world.make_bot()
    await world.say("第一问")
    world.clock.advance(SESSION_IDLE_S + 1)
    await world.say("第二问")
    assert world.runner.jobs[1].session_id == ""


@pytest.mark.asyncio
async def test_the_new_chat_command_forgets_the_conversation(world):
    world.make_bot()
    await world.say("第一问")
    await world.say("/新对话")
    await world.say("第二问")
    assert world.replies()[1] == messages.NEW_CHAT
    assert world.runner.jobs[1].session_id == ""


@pytest.mark.asyncio
async def test_a_failed_turn_keeps_the_conversation_it_started(world):
    world.make_bot()
    world.runner.script.append(TurnOutcome(status="failed", session_id="sess-9", retryable=True))
    await world.say("第一问")
    await world.say("再试一次")
    assert world.runner.jobs[1].session_id == "sess-9"


@pytest.mark.asyncio
async def test_the_conversation_survives_a_gateway_restart(world):
    world.make_bot()
    await world.say("第一问")
    store.save_runtime_state(world.bot.id, world.state)
    reloaded = store.load_runtime_state(world.bot.id)
    handler = StudentBotHandler(
        client=world.client,
        bot=world.bot,
        state=reloaded,
        outbound=Outbound(world.client, world.bot, reloaded, clock=world.clock),
        runner=world.runner,
        clock=world.clock,
    )
    world.handler, world.outbound, world.state = handler, handler._outbound, reloaded
    await world.say("第二问")
    assert world.runner.jobs[1].session_id == "sess-1"


# ---------------------------------------------------------------------------
# 回合没有正常结束时对学生说什么
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("outcome", "expected"),
    [
        (
            TurnOutcome(status="plan", code="admission_insufficient"),
            messages.plan_refusal("admission_insufficient"),
        ),
        (TurnOutcome(status="plan", code="plan_missing"), messages.plan_refusal("plan_missing")),
        (TurnOutcome(status="plan", code="plan_expired"), messages.plan_refusal("plan_expired")),
        (TurnOutcome(status="plan", code="something_new"), messages.plan_refusal("something_new")),
        (TurnOutcome(status="plan", code="no_model"), messages.plan_refusal("no_model")),
        (TurnOutcome(status="plan", code="no_vision"), messages.plan_refusal("no_vision")),
        (
            TurnOutcome(status="plan", code="image_limit", detail="一次最多 4 张图片。"),
            "一次最多 4 张图片。",
        ),
        (TurnOutcome(status="refused"), messages.REFUSED),
        (TurnOutcome(status="timeout"), messages.TIMED_OUT),
        (
            TurnOutcome(status="failed", code="history_budget_exceeded"),
            messages.HISTORY_FULL,
        ),
        (TurnOutcome(status="failed", retryable=True), messages.FAILED_RETRY),
        (TurnOutcome(status="failed", retryable=False), messages.FAILED_GENERIC),
        (TurnOutcome(status="ok", text="   "), messages.FAILED_GENERIC),
    ],
)
async def test_what_the_student_reads_when_there_is_no_answer(world, outcome, expected):
    world.make_bot()
    world.runner.script.append(outcome)
    await world.say("题目")
    assert world.replies() == [expected]


def test_each_reason_the_plan_cannot_answer_has_its_own_words():
    codes = ["admission_insufficient", "plan_missing", "plan_expired", "no_model", "no_vision"]
    texts = [messages.plan_refusal(code) for code in codes]
    assert len(set(texts)) == len(codes)
    assert messages.plan_refusal("something_new") not in texts
    # 看不了图那句要告诉学生怎么办：改用文字
    assert "文字" in messages.plan_refusal("no_vision")
    # 对话太长装不下：要告诉学生怎么办，而不是让他一遍遍重试
    assert "/新对话" in messages.HISTORY_FULL


@pytest.mark.asyncio
async def test_a_half_written_answer_is_sent_with_a_note(world):
    world.make_bot()
    world.runner.script.append(TurnOutcome(status="failed", text="先设未知数 x，", session_id="s"))
    await world.say("题目")
    assert world.replies() == [f"先设未知数 x，\n\n{messages.INTERRUPTED_NOTE}"]


@pytest.mark.asyncio
async def test_a_disabled_account_is_told_and_the_bot_stops(world):
    world.make_bot()
    world.runner.script.append(TurnOutcome(status="gone"))
    with pytest.raises(BotGone) as gone:
        await world.say("题目")
    assert gone.value.reason == "account"
    assert world.replies() == [messages.ACCOUNT_OFF]


@pytest.mark.asyncio
async def test_a_crashing_turn_is_reported_and_the_bot_keeps_going(world):
    world.make_bot()
    world.runner.script.append(RuntimeError("boom: secret detail"))
    await world.say("题目")
    assert world.replies() == [messages.FAILED_GENERIC]
    assert "secret" not in world.replies()[0]
    await world.say("再来")
    assert world.replies()[1] == "答案是 4。"


@pytest.mark.asyncio
async def test_a_cancelled_turn_is_not_swallowed(world):
    world.make_bot()
    world.runner.script.append(asyncio.CancelledError())
    with pytest.raises(asyncio.CancelledError):
        await world.say("题目")


# ---------------------------------------------------------------------------
# 额度提醒
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_a_tight_quota_is_mentioned_but_not_on_every_answer(world, monkeypatch):
    world.make_bot()
    tight = QuotaSummary(state="tight", plan_name="月卡", total_percent=15, week_percent=9)
    monkeypatch.setattr(
        "deeptutor.services.wechat.student_bot.quota.current_summary", lambda _: tight
    )
    await world.say("第一问")
    await world.say("第二问")
    assert messages.quota_reminder(tight) in world.replies()[0]
    assert messages.quota_reminder(tight) not in world.replies()[1]
    world.clock.advance(13 * 3600)
    await world.say("第三问")
    assert messages.quota_reminder(tight) in world.replies()[2]


@pytest.mark.asyncio
async def test_a_comfortable_quota_adds_nothing(world, monkeypatch):
    world.make_bot()
    fine = QuotaSummary(state="ok", total_percent=90, week_percent=80)
    monkeypatch.setattr(
        "deeptutor.services.wechat.student_bot.quota.current_summary", lambda _: fine
    )
    await world.say("第一问")
    assert world.replies() == ["答案是 4。"]


# ---------------------------------------------------------------------------
# 发不出去、补发、长回答
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_an_answer_that_cannot_be_sent_is_kept_for_the_next_message(world):
    world.make_bot()
    world.fake.fail("sendmessage", "ret-2", times=1)
    await world.say("第一问")
    assert world.replies() == []
    assert world.outbound.pending(OWNER) == 1
    await world.say("第二问")
    assert world.replies()[0].startswith(messages.OUTBOX_PREFIX)
    assert "答案是 4。" in world.replies()[0]
    assert world.replies()[1] == "答案是 4。"
    assert world.outbound.pending(OWNER) == 0


@pytest.mark.asyncio
async def test_a_very_long_answer_is_cut_to_the_reply_budget_with_a_note(world):
    world.make_bot()
    long_answer = "\n\n".join(f"第 {n} 步：把两边同时乘以 {n}，再整理。" * 12 for n in range(1, 80))
    world.runner.script.append(TurnOutcome(status="ok", text=long_answer, session_id="s"))
    await world.say("讲一下")
    sent = world.replies()
    assert 1 < len(sent) <= world.outbound._max_replies
    assert sent[-1].endswith(messages.TRUNCATED_NOTE)


@pytest.mark.asyncio
async def test_an_expired_wechat_login_while_sending_stops_the_bot(world):
    world.make_bot()
    world.fake.fail("sendmessage", "expired", times=1)
    with pytest.raises(ILinkSessionExpired):
        await world.say("题目")


# ---------------------------------------------------------------------------
# 「正在输入」
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_the_typing_indicator_shows_while_the_answer_is_slow_and_is_cleared(world):
    world.make_bot()
    world.runner.gate = asyncio.Event()
    task = asyncio.create_task(world.say("慢问题"))
    await asyncio.wait_for(world.runner.started.wait(), 3)
    for _ in range(100):
        if world.remote.typing:
            break
        await asyncio.sleep(0.01)
    assert world.remote.typing[0] == (OWNER, 1)
    world.runner.gate.set()
    await asyncio.wait_for(task, 3)
    assert world.remote.typing[-1] == (OWNER, 2)
    assert world.replies() == ["答案是 4。"]


@pytest.mark.asyncio
async def test_typing_trouble_never_blocks_the_answer(world):
    world.make_bot()
    world.fake.fail("getconfig", "http500", times=3)
    world.fake.fail("sendtyping", "network", times=3)
    await world.say("题目")
    assert world.replies() == ["答案是 4。"]


# ---------------------------------------------------------------------------
# 提交号
# ---------------------------------------------------------------------------


def test_the_same_wechat_message_always_gets_the_same_submission_id():
    bot_id = "wb_" + "a" * 32
    assert submission_id(bot_id, "123456") == submission_id(bot_id, "123456")
    assert submission_id(bot_id, "123456") != submission_id(bot_id, "123457")
    assert submission_id(bot_id, "123456") != submission_id("wb_" + "b" * 32, "123456")


@pytest.mark.parametrize("raw", ["x" * 300, "有空格 和 中文", "a/b?c=d"])
def test_awkward_message_ids_are_hashed_into_a_valid_submission_id(raw):
    bot_id = "wb_" + "a" * 32
    one = submission_id(bot_id, raw)
    assert one == submission_id(bot_id, raw)
    assert 1 <= len(one) <= 100 and one.isascii() and " " not in one


@pytest.mark.parametrize("raw", ["", "  ", "\n"])
def test_a_message_without_an_id_gets_a_random_submission_id(raw):
    bot_id = "wb_" + "a" * 32
    assert submission_id(bot_id, raw) != submission_id(bot_id, raw)


@pytest.mark.asyncio
async def test_activity_is_recorded_on_the_bot(world):
    world.make_bot()
    assert store.get_bot(world.bot.id).last_inbound_at == 0
    await world.say("题目")
    after = store.get_bot(world.bot.id)
    assert after.last_inbound_at > 0 and after.last_outbound_at > 0
