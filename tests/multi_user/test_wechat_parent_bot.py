"""家长微信机器人：先请家长确认，再只回答「孩子最近用得怎么样」；周日晚上尽力推一份周报。

微信一侧用假 iLink 服务。使用情况报告用一个固定的假报告：怎么数、怎么排版在
``tests/services/wechat/test_parent_reports.py``，读账本的那一步在文件最后连着真账本测。
"""

from __future__ import annotations

from datetime import datetime
import json
import time

import pytest

from deeptutor.multi_user import wechat_bindings as store
from deeptutor.multi_user.identity import delete_user, save_user
from deeptutor.services.wechat import messages
from deeptutor.services.wechat import parent_messages as texts
from deeptutor.services.wechat.common import BotGone
from deeptutor.services.wechat.ilink import ILinkClient, ILinkSessionExpired
from deeptutor.services.wechat.messages import LOCAL_TZ
from deeptutor.services.wechat.outbound import Outbound
from deeptutor.services.wechat.parent_bot import (
    WEEKLY_GRACE_S,
    WEEKLY_QUIET_S,
    ParentBotHandler,
    latest_weekly_moment,
)
from deeptutor.services.wechat.quota import QuotaSummary
from deeptutor.services.wechat.reports import UsageCounts, UsageReport, render
from tests.services.wechat.fake_ilink import FakeILink

OWNER = "wx-parent-1"


class Clock:
    """靠近真实时间的可拨动时钟（机器人记录里的过期判断用的是真实时间）。"""

    def __init__(self, now: float | None = None) -> None:
        self.now = time.time() if now is None else now

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


def beijing(year, month, day, hour=0, minute=0) -> float:
    return datetime(year, month, day, hour, minute, tzinfo=LOCAL_TZ).timestamp()


def canned_report(student_name: str = "stu") -> UsageReport:
    return UsageReport(
        student_name=student_name,
        now=datetime.fromtimestamp(beijing(2026, 12, 16, 12), LOCAL_TZ),
        counts=UsageCounts(
            week_days=3,
            week_questions=5,
            recent_days=5,
            recent_questions=7,
            last_asked_at=datetime.fromtimestamp(beijing(2026, 12, 16, 11), LOCAL_TZ),
        ),
        quota=QuotaSummary("ok", plan_name="基础版", total_percent=62, week_percent=40),
    )


class World:
    def __init__(self) -> None:
        save_user("boss", "not-a-real-hash", role="admin")  # 第一个账号总会被当成管理员
        self.student = save_user("stu", "not-a-real-hash", preset="student")["id"]
        self.fake = FakeILink()
        self.client = ILinkClient(http=self.fake.client(), send_retry_delays_s=(0, 0))
        self.clock = Clock()
        store.set_enabled(True)
        #: 报告生成器被问了几次、问的什么。
        self.report_calls: list[tuple[str, float]] = []
        self.report_result: UsageReport | None | Exception = canned_report()

    def build_report(self, student_id: str, now: float | None = None):
        self.report_calls.append((student_id, now))
        if isinstance(self.report_result, Exception):
            raise self.report_result
        return self.report_result

    def make_bot(
        self,
        *,
        active: bool = False,
        introduced: bool = False,
        created_at: float | None = None,
        activated_at: float | None = None,
        owner: str = OWNER,
    ):
        self.remote = self.fake.new_bot(owner)
        bot = store.create_bot(
            student_id=self.student,
            role=store.ROLE_PARENT,
            token=self.remote.token,
            ilink_bot_id=self.remote.bot_id,
            owner_id=owner,
            base_url="https://ilinkai.weixin.qq.com/",
            label="妈妈",
            now=created_at,
        )
        if active:
            store.update_bot(bot.id, consent_at=self.clock.now)
            bot = store.activate_bot(
                bot.id, now=self.clock.now if activated_at is None else activated_at
            )
        self.bot = bot
        self.state = store.load_runtime_state(bot.id)
        if introduced:
            self.state["extra"]["intro_at"] = self.clock.now
        self.outbound = Outbound(self.client, bot, self.state, clock=self.clock)
        self.handler = ParentBotHandler(
            bot=bot,
            state=self.state,
            outbound=self.outbound,
            clock=self.clock,
            report_builder=self.build_report,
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


def audit_lines(root) -> list[dict]:
    path = root / "data" / "system" / "audit" / "usage.jsonl"
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def audit_actions(root) -> list[str]:
    return [line["action"] for line in audit_lines(root)]


# ---------------------------------------------------------------------------
# 家长第一次说话：自我介绍，同意之前什么也不给
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_the_first_message_gets_an_introduction_and_no_numbers(world):
    world.make_bot()
    await world.say("你好")
    [intro] = world.replies()
    assert intro == texts.intro("stu")
    assert "「stu」" in intro and "同意" in intro and "取消" in intro
    assert texts.PRIVACY_LINE in intro
    assert world.report_calls == []
    assert store.get_bot(world.bot.id).state == store.STATE_PENDING
    assert world.state["extra"]["intro_at"] > 0


@pytest.mark.asyncio
async def test_the_introduction_says_what_the_parent_is_agreeing_to(world):
    # 家长的「同意」同时是学生绑定自己机器人时要的监护人确认，所以话里要写明白
    text = texts.intro("stu")
    assert "家长或监护人" in text
    assert "孩子在微信里使用学习机器人" in text
    assert "AI" in text
    assert "不会保存你发给我的话" in text


@pytest.mark.asyncio
async def test_saying_agree_first_still_gets_the_introduction_not_a_connection(world):
    # 家长还没看到说明就发了「同意」：不能算同意
    world.make_bot()
    await world.say("同意")
    assert world.replies() == [texts.intro("stu")]
    assert store.get_bot(world.bot.id).state == store.STATE_PENDING
    assert store.get_bot(world.bot.id).consent_at == 0


@pytest.mark.asyncio
async def test_an_introduction_that_did_not_arrive_is_said_again_not_kept_for_later(world):
    world.make_bot()
    world.remote.reply_quota = 0  # 微信拒收
    await world.say("你好")
    assert world.replies() == []
    assert not world.state["extra"].get("intro_at")
    assert world.outbound.pending(OWNER) == 0  # 不存进补发队列

    world.remote.reply_quota = 10
    await world.say("在吗")
    assert world.replies() == [texts.intro("stu")]
    assert world.state["extra"]["intro_at"] > 0


@pytest.mark.asyncio
async def test_a_deleted_student_gets_a_plain_explanation_and_the_bot_stops(world):
    world.make_bot()
    delete_user("stu")
    with pytest.raises(BotGone) as gone:
        await world.say("你好")
    assert gone.value.reason == "account"
    assert world.replies() == [texts.STUDENT_GONE]


# ---------------------------------------------------------------------------
# 同意、不同意
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_agreeing_connects_the_bot_and_sends_the_first_report(world, mu_isolated_root):
    world.make_bot(introduced=True)
    await world.say("同意")
    assert world.replies() == [texts.AGREED, render(canned_report())]
    after = store.get_bot(world.bot.id)
    assert after.state == store.STATE_ACTIVE and after.consent_at > 0 and after.activated_at > 0
    assert world.report_calls == [(world.student, world.clock.now)]
    assert "wechat_parent_agreed" in audit_actions(mu_isolated_root)


@pytest.mark.asyncio
async def test_the_agreement_is_what_lets_the_student_connect_their_own_bot(world):
    from deeptutor.services.wechat.binding import parent_has_agreed

    world.make_bot(introduced=True)
    assert not parent_has_agreed(store.list_bots(student_id=world.student))
    await world.say("同意")
    assert parent_has_agreed(store.list_bots(student_id=world.student))


@pytest.mark.asyncio
async def test_chatter_instead_of_an_answer_gets_a_short_reminder_and_changes_nothing(world):
    world.make_bot(introduced=True)
    await world.say("好的")
    await world.say("我同意你说的，但是我想先问问孩子")
    assert world.replies() == [texts.REMIND_CONSENT, texts.REMIND_CONSENT]
    assert store.get_bot(world.bot.id).state == store.STATE_PENDING
    assert world.report_calls == []


@pytest.mark.asyncio
async def test_declining_removes_the_bot_and_says_goodbye(world, mu_isolated_root):
    world.make_bot(introduced=True)
    with pytest.raises(BotGone) as gone:
        await world.say("取消")
    assert gone.value.reason == "declined"
    assert world.replies() == [texts.DECLINED]
    assert store.get_bot(world.bot.id) is None
    assert store.list_bots(student_id=world.student) == []
    assert "wechat_parent_declined" in audit_actions(mu_isolated_root)
    assert world.report_calls == []


@pytest.mark.asyncio
async def test_a_connection_nobody_confirmed_in_three_days_is_gone(world):
    created = time.time() - store.PENDING_TTL_S[store.ROLE_PARENT] - 60
    world.make_bot(created_at=created)
    with pytest.raises(BotGone) as gone:
        await world.say("同意")
    assert gone.value.reason == "removed"
    assert world.replies() == []


# ---------------------------------------------------------------------------
# 已连接：问情况、帮助、取消连接、周报开关
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_any_sentence_gets_the_usage_report_and_never_a_model_answer(world):
    world.make_bot(active=True)
    await world.say("孩子今天问了什么？")
    assert world.replies() == [render(canned_report())]
    assert world.report_calls == [(world.student, world.clock.now)]
    # 处理器根本没有「问模型」的入口：构造它不需要执行器
    assert not hasattr(world.handler, "_runner")


@pytest.mark.asyncio
async def test_the_report_is_asked_for_fresh_every_time(world):
    world.make_bot(active=True)
    await world.say("情况")
    world.clock.advance(60)
    await world.say("情况")
    assert len(world.report_calls) == 2 and len(world.replies()) == 2


@pytest.mark.asyncio
async def test_help_is_a_fixed_text_with_no_lookup(world):
    world.make_bot(active=True)
    await world.say("帮助")
    await world.say("/帮助")
    assert world.replies() == [texts.HELP, texts.HELP]
    assert world.report_calls == []


@pytest.mark.asyncio
async def test_unbinding_removes_the_bot_and_leaves_a_trace_in_the_audit_log(
    world, mu_isolated_root
):
    world.make_bot(active=True)
    with pytest.raises(BotGone) as gone:
        await world.say("取消连接")
    assert gone.value.reason == "unbound"
    assert world.replies() == [texts.UNBOUND]
    assert store.get_bot(world.bot.id) is None
    unbound = [line for line in audit_lines(mu_isolated_root) if line["action"] == "wechat_unbound"]
    assert len(unbound) == 1
    assert unbound[0]["summary"]["by"] == "parent" and unbound[0]["summary"]["role"] == "parent"
    assert "stu" not in json.dumps(unbound[0]["summary"])


@pytest.mark.asyncio
async def test_a_bare_cancel_after_connecting_asks_what_was_meant(world):
    world.make_bot(active=True)
    await world.say("不要")
    assert world.replies() == [texts.AMBIGUOUS_CANCEL]
    assert store.get_bot(world.bot.id).state == store.STATE_ACTIVE


@pytest.mark.asyncio
async def test_the_weekly_report_can_be_switched_off_and_on(world):
    world.make_bot(active=True)
    await world.say("关闭周报")
    assert world.state["extra"]["weekly"] is False
    await world.say("开启周报")
    assert "weekly" not in world.state["extra"]
    assert world.replies() == [texts.WEEKLY_OFF, texts.WEEKLY_ON]
    assert world.report_calls == []


@pytest.mark.asyncio
async def test_a_failed_lookup_says_so_instead_of_staying_silent(world):
    world.make_bot(active=True)
    world.report_result = RuntimeError("ledger down")
    await world.say("情况")
    assert world.replies() == [texts.REPORT_FAILED]


@pytest.mark.asyncio
async def test_a_student_who_is_gone_gets_a_plain_explanation(world):
    world.make_bot(active=True)
    world.report_result = None
    await world.say("情况")
    assert world.replies() == [texts.STUDENT_GONE]


@pytest.mark.asyncio
async def test_a_voice_message_is_read_through_its_transcript(world):
    world.make_bot(active=True)
    await world.receive(world.fake.inject_voice(world.remote, "孩子学得怎么样"))
    assert world.replies() == [render(canned_report())]


@pytest.mark.asyncio
async def test_voice_without_a_transcript_pictures_and_system_notices(world):
    world.make_bot(active=True)
    await world.receive(world.fake.inject_voice(world.remote, ""))
    await world.receive(world.fake.inject_image(world.remote))
    await world.receive(world.fake.inject(world.remote, []))  # 微信自己的通知，什么内容也没有
    assert world.replies() == [messages.VOICE_EMPTY, texts.TEXT_ONLY]
    assert world.report_calls == []


@pytest.mark.asyncio
async def test_activity_times_are_recorded(world):
    world.make_bot(active=True)
    await world.say("情况")
    after = store.get_bot(world.bot.id)
    assert after.last_inbound_at > 0 and after.last_outbound_at > 0


@pytest.mark.asyncio
async def test_a_bot_that_was_removed_or_replaced_stops_at_the_next_message(world):
    world.make_bot(active=True)
    message = world.fake.inject_text(world.remote, "情况")
    store.remove_bot(world.bot.id)
    with pytest.raises(BotGone) as gone:
        await world.receive(message)
    assert gone.value.reason == "removed"
    assert world.replies() == []


@pytest.mark.asyncio
async def test_a_bot_whose_login_expired_is_not_served(world):
    world.make_bot(active=True)
    store.mark_needs_rescan(world.bot.id)
    with pytest.raises(BotGone) as gone:
        await world.say("情况")
    assert gone.value.reason == store.STATE_NEEDS_RESCAN


@pytest.mark.asyncio
async def test_an_unsent_report_goes_out_with_the_parents_next_message(world):
    world.make_bot(active=True)
    world.remote.reply_quota = 0
    await world.say("情况")
    assert world.replies() == []
    assert world.outbound.pending(OWNER) == 1

    world.remote.reply_quota = 10
    await world.say("帮助")
    sent = world.replies()
    assert sent[0].startswith(messages.OUTBOX_PREFIX.strip())
    assert sent[-1] == texts.HELP


# ---------------------------------------------------------------------------
# 每周汇报
# ---------------------------------------------------------------------------

#: 2026-12-20 是周日。
DUE = beijing(2026, 12, 20, 20)


async def active_parent_who_wrote_recently(world, *, at: float, activated_days_ago: float = 10.0):
    """一个早就连好、最近（``at`` 前一小时）发过话的家长：周报要用他上一条消息的凭证。"""
    world.clock.now = at - 3600
    world.make_bot(active=True, activated_at=at - activated_days_ago * 86400)
    await world.say("情况")
    world.replies().clear()  # 只看后面推出来的
    world.remote.sent.clear()
    world.report_calls.clear()
    world.clock.now = at


@pytest.mark.asyncio
async def test_the_weekly_report_is_pushed_once_when_sunday_evening_comes(world):
    await active_parent_who_wrote_recently(world, at=DUE + 300)
    assert await world.handler.tick() is True
    [pushed] = world.replies()
    assert pushed == render(canned_report(), weekly=True)
    assert pushed.startswith(texts.WEEKLY_HEADER)
    assert world.state["extra"]["weekly_for"] == latest_weekly_moment(DUE + 300) == int(DUE)
    # 同一个周日只推一次
    assert await world.handler.tick() is False
    world.clock.advance(3600)
    assert await world.handler.tick() is False
    assert len(world.replies()) == 1


@pytest.mark.asyncio
async def test_nothing_is_pushed_before_sunday_evening_and_next_week_it_is_pushed_again(world):
    await active_parent_who_wrote_recently(world, at=DUE - 3600)
    assert await world.handler.tick() is True  # 上周日的汇报时刻：太久以前了，只记下不推
    assert world.replies() == []

    world.clock.now = DUE + 60
    assert await world.handler.tick() is True
    assert len(world.replies()) == 1

    world.clock.now = (
        DUE + 7 * 86400 + 60
    )  # 下个周日：再推一次（凭证已经用旧了，微信也许拒收，但要试）
    assert await world.handler.tick() is True
    assert world.state["extra"]["weekly_for"] == int(DUE + 7 * 86400)


@pytest.mark.asyncio
async def test_a_parent_who_turned_the_weekly_report_off_gets_nothing(world):
    await active_parent_who_wrote_recently(world, at=DUE + 300)
    await world.say("关闭周报")
    world.replies().clear()
    world.remote.sent.clear()
    assert await world.handler.tick() is True
    assert world.replies() == []
    assert world.state["extra"]["weekly_for"] == int(DUE)
    assert world.report_calls == []


@pytest.mark.asyncio
async def test_a_parent_who_connected_a_few_hours_ago_has_just_seen_a_report(world):
    await active_parent_who_wrote_recently(world, at=DUE + 300, activated_days_ago=0.1)
    assert await world.handler.tick() is True
    assert world.replies() == []
    assert world.state["extra"]["weekly_for"] == int(DUE)


@pytest.mark.asyncio
async def test_a_connection_made_just_over_a_day_before_sunday_evening_gets_the_report(world):
    days = (WEEKLY_QUIET_S + 600) / 86400
    await active_parent_who_wrote_recently(world, at=DUE + 300, activated_days_ago=days + 0.01)
    assert await world.handler.tick() is True
    assert len(world.replies()) == 1


@pytest.mark.asyncio
async def test_a_report_that_would_arrive_a_day_late_is_skipped(world):
    await active_parent_who_wrote_recently(world, at=DUE + WEEKLY_GRACE_S + 60)
    assert await world.handler.tick() is True
    assert world.replies() == []
    assert world.state["extra"]["weekly_for"] == int(DUE)


@pytest.mark.asyncio
async def test_a_parent_the_bot_cannot_reach_is_skipped_and_nothing_is_kept_for_later(world):
    world.clock.now = DUE + 300
    world.make_bot(active=True, activated_at=DUE - 10 * 86400)  # 从没发过消息：没有凭证
    assert await world.handler.tick() is True
    assert world.replies() == []
    assert world.outbound.pending(OWNER) == 0
    assert world.state["extra"]["weekly_for"] == int(DUE)


@pytest.mark.asyncio
async def test_a_push_wechat_refuses_is_forgotten_not_retried_and_not_kept(world):
    await active_parent_who_wrote_recently(world, at=DUE + 300)
    world.remote.reply_quota = 0  # 微信拒收
    assert await world.handler.tick() is True
    assert world.replies() == []
    assert world.outbound.pending(OWNER) == 0
    assert world.state["extra"]["weekly_for"] == int(DUE)  # 记下了：不会每隔几秒再试
    assert await world.handler.tick() is False


@pytest.mark.asyncio
async def test_a_failed_lookup_does_not_stop_the_week_from_being_marked(world):
    await active_parent_who_wrote_recently(world, at=DUE + 300)
    world.report_result = RuntimeError("ledger down")
    assert await world.handler.tick() is True
    assert world.state["extra"]["weekly_for"] == int(DUE)
    assert world.replies() == []  # 周报推不出去就不推，不用「暂时查不到」去打扰家长


@pytest.mark.asyncio
async def test_the_weekly_push_does_nothing_before_the_parent_agreed(world):
    world.clock.now = DUE + 300
    world.make_bot(introduced=True)
    assert await world.handler.tick() is False
    assert "weekly_for" not in world.state["extra"]
    assert world.replies() == []


@pytest.mark.asyncio
async def test_the_weekly_push_stops_a_bot_that_was_removed(world):
    await active_parent_who_wrote_recently(world, at=DUE + 300)
    store.remove_bot(world.bot.id)
    with pytest.raises(BotGone):
        await world.handler.tick()


@pytest.mark.asyncio
async def test_an_expired_login_surfaces_from_the_weekly_push(world):
    await active_parent_who_wrote_recently(world, at=DUE + 300)
    world.fake.expire_session(world.remote)
    with pytest.raises(ILinkSessionExpired):
        await world.handler.tick()


@pytest.mark.asyncio
async def test_a_push_counts_as_activity(world):
    await active_parent_who_wrote_recently(world, at=DUE + 300)
    store.update_bot(
        world.bot.id, last_outbound_at=1.0
    )  # 活动时间一分钟内最多写一次：先拨到很久以前
    await world.handler.tick()
    assert store.get_bot(world.bot.id).last_outbound_at > 1.0


# ---------------------------------------------------------------------------
# 连着真账本：学生提过几个问题，家长就看到几个
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_the_report_is_built_from_the_real_ledger_and_shows_no_content(
    world, monkeypatch, tmp_path
):
    from uuid import uuid4

    from deeptutor.services.plans.access import BillingIdentity
    from deeptutor.services.plans.store import PlanStore
    from deeptutor.services.wechat.reports import build_report

    clock = Clock(beijing(2026, 12, 16, 12))
    ledger = PlanStore(tmp_path / "plans.sqlite3", clock=clock)
    secret = "我不想让家长知道我在问什么"
    for hours_ago in (1, 3, 30):
        clock.now = beijing(2026, 12, 16, 12) - hours_ago * 3600
        identity = BillingIdentity(world.student, uuid4().hex, uuid4().hex, "turn")
        ledger.begin_execution(identity, {"content": secret})
        ledger.finish_execution(identity)
    # 别人的提问不算
    other = BillingIdentity("u_" + "9" * 32, uuid4().hex, uuid4().hex, "turn")
    ledger.begin_execution(other, {"content": "别人的"})
    monkeypatch.setattr("deeptutor.services.plans.store.get_plan_store", lambda: ledger)

    report = build_report(world.student, beijing(2026, 12, 16, 12))

    assert report is not None and report.student_name == "stu"
    assert report.counts.week_questions == 3 and report.counts.recent_questions == 3
    assert report.counts.week_days == 2  # 12-16 和 12-15（30 小时前）
    text = render(report)
    assert secret not in text
    assert "3" in text and "stu" in text


@pytest.mark.asyncio
async def test_a_student_who_does_not_exist_has_no_report(world, monkeypatch, tmp_path):
    from deeptutor.services.wechat.reports import build_report

    assert build_report("u_" + "1" * 32, beijing(2026, 12, 16, 12)) is None


# ---------------------------------------------------------------------------
# 家长同意之后，机器人把孩子现成的家长网页链接发过去
# ---------------------------------------------------------------------------

SITE = "https://study.example.com"


def give_the_student_a_link(world, *, site: str | None = SITE):
    """建号时自动有的那个家长链接（这里的学生是直接存进去的，所以补一个）和管理员填的站点地址。"""
    from deeptutor.multi_user import parent_links

    if site is not None:
        store.set_public_url(site)
    return parent_links.create_link(world.student, created_by="boss")


@pytest.mark.asyncio
async def test_agreeing_sends_the_link_after_the_first_report(world):
    link = give_the_student_a_link(world)
    world.make_bot(introduced=True)
    await world.say("同意")
    assert world.replies() == [
        texts.AGREED,
        render(canned_report()),
        texts.link_message("stu", f"{SITE}/parent/{link.token}"),
    ]


@pytest.mark.asyncio
async def test_without_a_site_address_the_parent_just_gets_the_report(world):
    give_the_student_a_link(world, site=None)
    world.make_bot(introduced=True)
    await world.say("同意")
    assert world.replies() == [texts.AGREED, render(canned_report())]


@pytest.mark.asyncio
async def test_a_link_the_admin_switched_off_is_not_made_again_for_the_parent(world):
    from deeptutor.multi_user import parent_links

    store.set_public_url(SITE)
    assert parent_links.get_link(world.student) is None
    world.make_bot(introduced=True)
    await world.say("同意")
    assert world.replies() == [texts.AGREED, render(canned_report())]
    assert parent_links.get_link(world.student) is None


@pytest.mark.asyncio
async def test_the_introduction_only_promises_a_link_that_will_come(world):
    assert "网页链接" not in texts.intro("stu")
    assert "网页链接" in texts.intro("stu", with_link=True)

    world.make_bot()
    await world.say("你好")
    assert world.replies() == [texts.intro("stu")]

    give_the_student_a_link(world)
    world.make_bot(owner="wx-parent-2")
    await world.say("你好")
    assert world.replies() == [texts.intro("stu", with_link=True)]


@pytest.mark.asyncio
async def test_asking_for_the_link_sends_it_again_and_follows_a_new_one(world):
    first = give_the_student_a_link(world)
    world.make_bot(active=True)
    await world.say("链接")
    await world.say("/链接。")
    newer = give_the_student_a_link(world)  # 管理员重新生成：旧的作废
    await world.say("家长链接")
    assert world.replies() == [
        texts.link_message("stu", f"{SITE}/parent/{first.token}"),
        texts.link_message("stu", f"{SITE}/parent/{first.token}"),
        texts.link_message("stu", f"{SITE}/parent/{newer.token}"),
    ]
    assert world.report_calls == []  # 要链接不用查账本


@pytest.mark.asyncio
async def test_asking_for_a_link_that_does_not_exist_says_so(world):
    world.make_bot(active=True)
    await world.say("链接")
    give_the_student_a_link(world, site=None)
    await world.say("链接")
    assert world.replies() == [texts.LINK_UNAVAILABLE, texts.LINK_UNAVAILABLE]


@pytest.mark.asyncio
async def test_the_site_address_can_come_from_the_deployment_and_the_admins_wins(
    world, monkeypatch
):
    link = give_the_student_a_link(world, site=None)
    monkeypatch.setenv("DEEPTUTOR_PUBLIC_URL", "https://from-env.example.com/")
    world.make_bot(active=True)
    await world.say("链接")
    store.set_public_url(SITE)
    await world.say("链接")
    assert world.replies() == [
        texts.link_message("stu", f"https://from-env.example.com/parent/{link.token}"),
        texts.link_message("stu", f"{SITE}/parent/{link.token}"),
    ]


@pytest.mark.asyncio
async def test_a_link_wechat_refused_is_not_kept_on_disk_for_later(world, mu_isolated_root):
    link = give_the_student_a_link(world)
    world.make_bot(introduced=True)
    world.remote.reply_quota = 2  # 同意的话和第一份报告送到了，链接被拒
    await world.say("同意")
    assert world.replies() == [texts.AGREED, render(canned_report())]
    assert world.outbound.pending(OWNER) == 0
    # 口令本来就不落盘：机器人的运行状态里也不能有它
    for path in (mu_isolated_root / "data" / "system" / "wechat").rglob("*.json"):
        assert link.token not in path.read_text(encoding="utf-8"), path
    # 家长自己要，就给
    world.remote.reply_quota = 10
    await world.say("链接")
    assert world.replies()[-1] == texts.link_message("stu", f"{SITE}/parent/{link.token}")


@pytest.mark.asyncio
async def test_the_link_is_not_written_to_the_log(world, caplog):
    import logging

    link = give_the_student_a_link(world)
    world.make_bot(introduced=True)
    with caplog.at_level(logging.DEBUG):
        await world.say("同意")
        await world.say("链接")
    assert link.token not in caplog.text


@pytest.mark.asyncio
async def test_help_mentions_the_link_word(world):
    assert "「链接」" in texts.HELP


@pytest.mark.asyncio
async def test_a_deleted_student_gets_the_plain_explanation_not_a_link(world):
    # 真删账号时 purge 会清掉链接；这里只删账号、链接文件还在，也不能把链接发出去
    give_the_student_a_link(world)
    world.make_bot(active=True)
    delete_user("stu")
    await world.say("链接")
    assert world.replies() == [texts.STUDENT_GONE]
