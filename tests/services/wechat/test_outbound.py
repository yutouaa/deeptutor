"""往微信发话：分段、回复条数、发不出去时存起来等下一条入站消息。"""

from __future__ import annotations

import pytest

from deeptutor.multi_user.wechat_bindings import STATE_ACTIVE, Bot
from deeptutor.services.wechat import messages
from deeptutor.services.wechat.ilink import ILinkClient, ILinkSessionExpired
from deeptutor.services.wechat.outbound import OUTBOX_MAX_AGE_S, Outbound
from tests.services.wechat.fake_ilink import FakeILink

OWNER = "wx-owner"


class Clock:
    def __init__(self) -> None:
        self.now = 1_000_000.0

    def __call__(self) -> float:
        return self.now


def make(*, reply_quota: int = 10, max_replies: int = 4, segment_chars: int = 200):
    fake = FakeILink()
    fake_bot = fake.new_bot(OWNER)
    fake_bot.reply_quota = reply_quota
    client = ILinkClient(http=fake.client(), send_retry_delays_s=(0, 0))
    bot = Bot(
        id="wb_" + "1" * 32,
        student_id="u_" + "2" * 32,
        role="student",
        state=STATE_ACTIVE,
        token=fake_bot.token,
        base_url="https://ilinkai.weixin.qq.com/",
    )
    clock = Clock()
    state: dict = {"contexts": {}, "extra": {}}
    out = Outbound(
        client, bot, state, max_replies=max_replies, segment_chars=segment_chars, clock=clock
    )
    return fake, fake_bot, out, state, clock


def inbound(fake: FakeILink, fake_bot, out: Outbound, text: str = "hi") -> None:
    message = fake.inject_text(fake_bot, text)
    out.note_inbound(OWNER, message["context_token"])


@pytest.mark.asyncio
async def test_a_short_answer_is_one_message_with_markdown_tidied():
    fake, fake_bot, out, _state, _clock = make()
    inbound(fake, fake_bot, out)
    report = await out.say(OWNER, "这是**重点**，公式 $x^2$。")
    assert report.sent == 1 and report.complete and not report.truncated
    assert fake_bot.texts() == ["这是重点，公式 x²。"]


@pytest.mark.asyncio
async def test_fixed_sentences_are_sent_as_written():
    fake, fake_bot, out, _state, _clock = make()
    inbound(fake, fake_bot, out)
    await out.say(OWNER, "· /新对话：换话题\n· a_b_c *x*", plain=True)
    assert fake_bot.texts() == ["· /新对话：换话题\n· a_b_c *x*"]


@pytest.mark.asyncio
async def test_a_long_answer_is_split_and_counts_against_the_budget():
    fake, fake_bot, out, _state, _clock = make(max_replies=4, segment_chars=200)
    inbound(fake, fake_bot, out)
    report = await out.say(OWNER, "。".join(f"第{i}句话说的是一个比较长的内容" for i in range(80)))
    assert report.sent == 4 and report.truncated and report.complete
    assert out.replies_left(OWNER) == 0
    texts = fake_bot.texts()
    assert len(texts) == 4 and all(len(t) <= 200 for t in texts)
    assert texts[-1].endswith(messages.TRUNCATED_NOTE)


@pytest.mark.asyncio
async def test_each_inbound_message_starts_the_count_again_and_uses_its_own_token():
    fake, fake_bot, out, _state, _clock = make(max_replies=2)
    inbound(fake, fake_bot, out, "one")
    await out.say(OWNER, "a")
    await out.say(OWNER, "b")
    assert out.replies_left(OWNER) == 0
    inbound(fake, fake_bot, out, "two")
    assert out.replies_left(OWNER) == 2
    assert (await out.say(OWNER, "c")).sent == 1
    assert [m["context_token"] for m in fake_bot.sent][-1] == fake_bot.contexts[OWNER]


@pytest.mark.asyncio
async def test_without_a_context_nothing_is_sent_but_nothing_is_lost():
    fake, fake_bot, out, state, _clock = make()
    report = await out.say(OWNER, "没人问我，但我有话说")
    assert report.sent == 0 and report.stashed == 1
    assert fake_bot.sent == []
    assert out.pending(OWNER) == 1 and out.dirty
    assert state["extra"]["outbox"]["user"] == OWNER


@pytest.mark.asyncio
async def test_a_rejected_send_is_kept_and_goes_out_after_the_next_inbound_message():
    # 假服务只让回 1 条：第 2 条被拒
    fake, fake_bot, out, _state, _clock = make(reply_quota=1, max_replies=4, segment_chars=200)
    inbound(fake, fake_bot, out)
    report = await out.say(OWNER, "。".join(f"第{i}句话说的是一个比较长的内容" for i in range(14)))
    assert report.sent == 1 and report.stashed >= 1 and not report.complete
    kept = out.pending(OWNER)
    assert kept == report.stashed

    inbound(fake, fake_bot, out, "还在吗")
    fake_bot.reply_quota = 10
    flushed = await out.flush(OWNER, share=1)
    assert flushed.complete and flushed.sent >= 1
    assert fake_bot.texts()[1].startswith(messages.OUTBOX_PREFIX.strip())
    assert out.pending(OWNER) == 0


@pytest.mark.asyncio
async def test_a_flush_leaves_half_the_replies_for_the_new_question():
    fake, fake_bot, out, _state, _clock = make(reply_quota=1, max_replies=6, segment_chars=200)
    inbound(fake, fake_bot, out)
    await out.say(OWNER, "。".join(f"第{i}句话说的是一个比较长的内容" for i in range(60)))
    kept = out.pending(OWNER)
    assert kept >= 4
    inbound(fake, fake_bot, out, "还在吗")
    fake_bot.reply_quota = 10
    report = await out.flush(OWNER)  # 剩 6 条：补发最多 3 条，其余继续存着
    assert report.sent == 3 and not report.complete
    assert out.replies_left(OWNER) == 3
    assert out.pending(OWNER) >= 1  # 没补完的还在队里


@pytest.mark.asyncio
async def test_a_rejection_during_the_flush_keeps_the_text_for_later():
    fake, fake_bot, out, _state, _clock = make()
    await out.say(OWNER, "存一下")
    assert out.pending(OWNER) == 1
    inbound(fake, fake_bot, out)
    fake.fail("sendmessage", "ret-2", times=1)
    report = await out.flush(OWNER)
    assert report.sent == 0 and report.stashed >= 1
    assert out.pending(OWNER) >= 1


@pytest.mark.asyncio
async def test_old_unsent_text_is_dropped_rather_than_arriving_a_day_late():
    fake, fake_bot, out, _state, clock = make()
    await out.say(OWNER, "存一下")
    clock.now += OUTBOX_MAX_AGE_S + 1
    inbound(fake, fake_bot, out)
    assert out.pending(OWNER) == 0
    report = await out.flush(OWNER)
    assert report.sent == 0 and fake_bot.sent == []


@pytest.mark.asyncio
async def test_an_expired_login_is_not_swallowed():
    fake, fake_bot, out, _state, _clock = make()
    inbound(fake, fake_bot, out)
    fake.expire_session(fake_bot)
    with pytest.raises(ILinkSessionExpired):
        await out.say(OWNER, "你好")


@pytest.mark.asyncio
async def test_a_dropped_connection_is_retried_by_the_client_and_still_one_message():
    fake, fake_bot, out, _state, _clock = make()
    inbound(fake, fake_bot, out)
    fake.fail("sendmessage", "network", times=1)
    report = await out.say(OWNER, "你好")
    assert report.sent == 1 and fake_bot.texts() == ["你好"]


@pytest.mark.asyncio
async def test_empty_text_sends_nothing():
    fake, fake_bot, out, _state, _clock = make()
    inbound(fake, fake_bot, out)
    assert (await out.say(OWNER, "  \n ")).sent == 0
    assert fake_bot.sent == []


@pytest.mark.asyncio
async def test_a_message_that_may_not_be_kept_is_dropped_when_it_cannot_be_sent():
    # 每周汇报、自我介绍这类话过了时就没意义：发不出去就丢掉，不存进队列
    fake, fake_bot, out, _state, _clock = make()
    report = await out.say(OWNER, "每周汇报", plain=True, stash=False)  # 从没收到过消息，没有凭证
    assert report.sent == 0 and report.stashed == 0 and report.dropped == 1
    assert not report.complete
    assert out.pending(OWNER) == 0 and not out.dirty
    assert fake_bot.sent == []


@pytest.mark.asyncio
async def test_a_rejected_send_that_may_not_be_kept_is_dropped_not_stored():
    fake, fake_bot, out, _state, _clock = make(reply_quota=1, max_replies=4, segment_chars=200)
    inbound(fake, fake_bot, out)
    long_text = "。".join(f"第{i}句话说的是一个比较长的内容" for i in range(14))
    report = await out.say(OWNER, long_text, plain=True, stash=False)
    assert report.sent == 1 and report.dropped >= 1 and report.stashed == 0
    assert out.pending(OWNER) == 0  # 没有留到下一条消息再补发


@pytest.mark.asyncio
async def test_a_message_that_may_not_be_kept_is_still_sent_normally_when_it_can_be():
    fake, fake_bot, out, _state, _clock = make()
    inbound(fake, fake_bot, out)
    report = await out.say(OWNER, "你好", plain=True, stash=False)
    assert report.sent == 1 and report.complete
    assert fake_bot.texts() == ["你好"]
