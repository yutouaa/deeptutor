"""微信网关：谁该被接上、谁该停、消息怎么去重、连不上时怎么退让、重启后怎么接着走。

微信一侧是假 iLink 服务，聊天回合是假执行器；这里验证网关自己的行为。
"""

from __future__ import annotations

import asyncio
from datetime import datetime
import json
import time

import pytest
import pytest_asyncio

from deeptutor.multi_user import wechat_bindings as store
from deeptutor.multi_user.identity import save_user, set_disabled
from deeptutor.services.wechat import messages
from deeptutor.services.wechat import parent_messages as parent_texts
from deeptutor.services.wechat.gateway import (
    COOLDOWN_BASE_S,
    MIN_POLL_GAP_S,
    POLL_FAIL_LIMIT,
    WechatGateway,
    student_is_usable,
)
from deeptutor.services.wechat.ilink import ILinkClient
from deeptutor.services.wechat.messages import LOCAL_TZ
from deeptutor.services.wechat.quota import QuotaSummary
from deeptutor.services.wechat.reports import UsageCounts, UsageReport, render
from deeptutor.services.wechat.turns import TurnOutcome
from tests.services.wechat.fake_ilink import FakeILink
from tests.services.wechat.fake_runner import FakeRunner

OWNER = "wx-owner-1"
PARENT = "wx-parent-1"

CANNED_REPORT = UsageReport(
    student_name="stu",
    now=datetime(2026, 12, 20, 20, 0, tzinfo=LOCAL_TZ),
    counts=UsageCounts(week_days=3, week_questions=5, recent_days=5, recent_questions=7),
    quota=QuotaSummary("ok", plan_name="基础版", total_percent=62, week_percent=40),
)


class Clock:
    def __init__(self) -> None:
        self.now = time.time()

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


async def no_sleep(_seconds: float) -> None:
    await asyncio.sleep(0)


async def wait_for(predicate, timeout: float = 4.0) -> None:
    deadline = time.monotonic() + timeout
    while not predicate():
        if time.monotonic() > deadline:
            raise AssertionError("condition not reached in time")
        await asyncio.sleep(0.01)


class World:
    def __init__(self) -> None:
        save_user("boss", "not-a-real-hash", role="admin")  # 第一个账号总会被当成管理员
        self.student = save_user("stu", "not-a-real-hash", preset="student")["id"]
        self.fake = FakeILink()
        self.client = ILinkClient(http=self.fake.client(), send_retry_delays_s=(0, 0))
        self.clock = Clock()
        self.runner = FakeRunner()
        #: 家长问使用情况时，报告生成器被问了几次。
        self.report_calls: list[str] = []
        store.set_enabled(True)
        self.gateway = WechatGateway(
            self.runner,
            client_getter=lambda: self.client,
            interval_s=0.01,
            clock=self.clock,
            worker_sleep=no_sleep,
            report_builder=self.build_report,
        )
        self.bots: dict[str, tuple] = {}

    def build_report(self, student_id: str, now: float | None = None) -> UsageReport:
        self.report_calls.append(student_id)
        return CANNED_REPORT

    def add_bot(
        self,
        *,
        owner: str = OWNER,
        active: bool = True,
        student: str = "",
        pair_code="4821",
        role: str = store.ROLE_STUDENT,
        activated_at: float | None = None,
    ):
        remote = self.fake.new_bot(owner)
        bot = store.create_bot(
            student_id=student or self.student,
            role=role,
            token=remote.token,
            ilink_bot_id=remote.bot_id,
            owner_id=owner,
            base_url="https://ilinkai.weixin.qq.com/",
            pair_code=pair_code,
            label="妈妈" if role == store.ROLE_PARENT else "",
        )
        if active:
            if role == store.ROLE_PARENT:
                store.update_bot(bot.id, consent_at=time.time())
            bot = store.activate_bot(bot.id, now=activated_at)
        self.bots[bot.id] = (bot, remote)
        return bot, remote

    async def start_worker(self, bot):
        await self.gateway.reconcile_once()
        await wait_for(lambda: bot.id in self.gateway.running_bot_ids)


@pytest_asyncio.fixture
async def world(mu_isolated_root):
    w = World()
    yield w
    await w.gateway.stop()


def audit_actions(root) -> list[str]:
    path = root / "data" / "system" / "audit" / "usage.jsonl"
    if not path.exists():
        return []
    return [json.loads(line)["action"] for line in path.read_text(encoding="utf-8").splitlines()]


# ---------------------------------------------------------------------------
# 谁该被接上
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_nothing_runs_while_the_switch_is_off(world):
    world.add_bot()
    store.set_enabled(False)
    await world.gateway.reconcile_once()
    assert world.gateway.running_bot_ids == frozenset()
    assert world.fake.calls("notifystart") == []
    assert world.fake.calls("getupdates") == []


@pytest.mark.asyncio
async def test_an_active_bot_is_connected_and_answers(world):
    bot, remote = world.add_bot()
    await world.start_worker(bot)
    world.fake.inject_text(remote, "2+2 等于几？")
    await wait_for(lambda: remote.texts())
    assert remote.texts() == ["答案是 4。"]
    assert remote.started == 1
    [job] = world.runner.jobs
    assert job.student_id == world.student and job.text == "2+2 等于几？"


@pytest.mark.asyncio
async def test_a_new_bot_pairs_through_the_gateway(world):
    bot, remote = world.add_bot(active=False)
    await world.start_worker(bot)
    world.fake.inject_text(remote, "4821")
    await wait_for(lambda: store.get_bot(bot.id).state == store.STATE_ACTIVE)
    await wait_for(lambda: remote.texts())
    assert remote.texts() == [messages.WELCOME]
    assert world.runner.jobs == []


@pytest.mark.asyncio
async def test_five_wrong_codes_through_the_gateway_remove_the_bot_and_stop_the_worker(world):
    bot, remote = world.add_bot(active=False)
    await world.start_worker(bot)
    for _ in range(5):
        world.fake.inject_text(remote, "0000")
    await wait_for(lambda: store.get_bot(bot.id) is None)
    await wait_for(lambda: world.gateway._workers[bot.id].task.done())
    await world.gateway.reconcile_once()
    assert world.gateway.running_bot_ids == frozenset()
    assert remote.texts()[-1] == messages.PAIR_LOCKED


@pytest.mark.asyncio
async def test_messages_from_anyone_but_the_owner_are_ignored(world):
    bot, remote = world.add_bot()
    await world.start_worker(bot)
    world.fake.inject_text(remote, "我是别人", from_user="wx-stranger")
    world.fake.inject_text(remote, "我才是主人")
    await wait_for(lambda: remote.texts())
    assert [job.text for job in world.runner.jobs] == ["我才是主人"]
    assert remote.texts(to_user="wx-stranger") == []


@pytest.mark.asyncio
async def test_the_bots_own_echoed_messages_are_ignored(world):
    bot, remote = world.add_bot()
    await world.start_worker(bot)
    world.fake.inject_text(remote, "回显", extra={"message_type": 2})
    world.fake.inject_text(remote, "真问题")
    await wait_for(lambda: remote.texts())
    assert [job.text for job in world.runner.jobs] == ["真问题"]


@pytest.mark.asyncio
async def test_accounts_that_are_not_active_students_are_never_served(world):
    plain = save_user("plain", "not-a-real-hash")["id"]
    admin = save_user("boss", "not-a-real-hash", role="admin")["id"]
    for index, account in enumerate((plain, admin)):
        world.add_bot(owner=f"wx-other-{index}", student=account)
    assert not student_is_usable(plain) and not student_is_usable(admin)
    assert not student_is_usable("u_" + "0" * 32)
    await world.gateway.reconcile_once()
    assert world.gateway.running_bot_ids == frozenset()
    assert world.fake.calls("getupdates") == []


def test_the_gateway_and_the_turn_runner_agree_on_who_is_a_student(world):
    """网关只接学生账号的机器人，回合执行器也只替学生账号说话：两处判断必须一致。"""
    from deeptutor.app.wechat_turns import student_actor
    from deeptutor.multi_user.identity import get_user, set_preset

    plain = save_user("plain", "not-a-real-hash")["id"]
    admin = get_user("boss")["id"]
    set_preset("boss", "student")  # 管理员即使被标成学生套餐，也不是学生账号
    cases = {
        world.student: True,
        plain: False,
        admin: False,
        "u_" + "0" * 32: False,
    }
    for account, expected in cases.items():
        assert student_is_usable(account) is expected
        assert (student_actor(account) is not None) is expected
    actor = student_actor(world.student)
    assert actor.id == world.student and actor.role == "user"
    set_disabled("stu", True)
    assert not student_is_usable(world.student) and student_actor(world.student) is None


@pytest.mark.asyncio
async def test_a_disabled_student_is_disconnected_and_comes_back_when_enabled(world):
    bot, remote = world.add_bot()
    await world.start_worker(bot)
    set_disabled("stu", True)
    await world.gateway.reconcile_once()
    assert world.gateway.running_bot_ids == frozenset()
    assert remote.stopped == 1
    set_disabled("stu", False)
    await world.start_worker(bot)
    await wait_for(lambda: remote.started == 2)


@pytest.mark.asyncio
async def test_unbinding_stops_the_worker(world):
    bot, remote = world.add_bot()
    await world.start_worker(bot)
    store.remove_bot(bot.id)
    await world.gateway.reconcile_once()
    assert world.gateway.running_bot_ids == frozenset()
    assert remote.stopped == 1


@pytest.mark.asyncio
async def test_turning_the_switch_off_stops_everything_and_on_restarts_it(world):
    bot, remote = world.add_bot()
    await world.start_worker(bot)
    store.set_enabled(False)
    await world.gateway.reconcile_once()
    assert world.gateway.running_bot_ids == frozenset()
    store.set_enabled(True)
    await world.start_worker(bot)
    await wait_for(lambda: remote.started == 2)


@pytest.mark.asyncio
async def test_scanning_again_replaces_the_old_worker(world):
    old, old_remote = world.add_bot()
    await world.start_worker(old)
    new_remote = world.fake.new_bot(OWNER)
    new = store.create_bot(
        student_id=world.student,
        role=store.ROLE_STUDENT,
        token=new_remote.token,
        ilink_bot_id=new_remote.bot_id,
        owner_id=OWNER,
        base_url="https://ilinkai.weixin.qq.com/",
        pair_code="1357",
        replace_bot_id=old.id,
    )
    await world.start_worker(new)
    await wait_for(lambda: new_remote.started == 1)
    assert old.id not in world.gateway.running_bot_ids
    assert old_remote.stopped == 1


# ---------------------------------------------------------------------------
# 消息：去重、顺序、不丢
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_a_repeated_message_id_is_answered_once(world):
    bot, remote = world.add_bot()
    await world.start_worker(bot)
    world.fake.inject_text(remote, "同一条", message_id="m-1")
    await wait_for(lambda: len(remote.texts()) == 1)
    world.fake.inject_text(remote, "同一条", message_id="m-1")
    world.fake.inject_text(remote, "另一条", message_id="m-2")
    await wait_for(lambda: len(remote.texts()) == 2)
    assert [job.text for job in world.runner.jobs] == ["同一条", "另一条"]


@pytest.mark.asyncio
async def test_progress_is_saved_after_every_message(world):
    bot, remote = world.add_bot()
    await world.start_worker(bot)
    world.fake.inject_text(remote, "第一问", message_id="m-1")
    await wait_for(lambda: remote.texts())
    await wait_for(lambda: store.load_runtime_state(bot.id)["cursor"] == "1")
    state = store.load_runtime_state(bot.id)
    assert "m-1" in state["seen"]
    assert state["contexts"][OWNER]["token"]
    assert state["extra"]["session"]["id"] == "sess-1"


@pytest.mark.asyncio
async def test_a_restart_does_not_answer_old_messages_again(world):
    bot, remote = world.add_bot()
    await world.start_worker(bot)
    world.fake.inject_text(remote, "第一问", message_id="m-1")
    await wait_for(lambda: store.load_runtime_state(bot.id)["cursor"] == "1")
    await world.gateway.stop()

    # 游标丢了（比如状态文件被恢复成旧的）：微信把 m-1 又发一遍，但已处理表挡得住
    state = store.load_runtime_state(bot.id)
    state["cursor"] = ""
    store.save_runtime_state(bot.id, state)
    world.gateway = WechatGateway(
        world.runner,
        client_getter=lambda: world.client,
        interval_s=0.01,
        clock=world.clock,
        worker_sleep=no_sleep,
    )
    await world.start_worker(bot)
    world.fake.inject_text(remote, "第二问", message_id="m-2")
    await wait_for(lambda: len(remote.texts()) == 2)
    assert [job.text for job in world.runner.jobs] == ["第一问", "第二问"]


@pytest.mark.asyncio
async def test_a_slow_answer_does_not_lose_or_reorder_the_next_message(world):
    bot, remote = world.add_bot()
    world.runner.gate = asyncio.Event()
    await world.start_worker(bot)
    world.fake.inject_text(remote, "慢的一问")
    await asyncio.wait_for(world.runner.started.wait(), 3)
    world.fake.inject_text(remote, "紧跟着的一问")
    await asyncio.sleep(0.1)
    assert len(world.runner.jobs) == 1  # 一个学生同一时间只有一个回合
    world.runner.gate.set()
    await wait_for(lambda: len(remote.texts()) == 2)
    assert [job.text for job in world.runner.jobs] == ["慢的一问", "紧跟着的一问"]


@pytest.mark.asyncio
async def test_stopping_during_a_turn_leaves_the_message_to_be_answered_after_restart(world):
    bot, remote = world.add_bot()
    world.runner.gate = asyncio.Event()
    await world.start_worker(bot)
    world.fake.inject_text(remote, "回答到一半", message_id="m-1")
    await asyncio.wait_for(world.runner.started.wait(), 3)
    await world.gateway.stop()
    state = store.load_runtime_state(bot.id)
    assert "m-1" not in state["seen"] and state["cursor"] == ""

    world.runner.gate = None
    world.gateway = WechatGateway(
        world.runner,
        client_getter=lambda: world.client,
        interval_s=0.01,
        clock=world.clock,
        worker_sleep=no_sleep,
    )
    await world.start_worker(bot)
    await wait_for(lambda: remote.texts())
    # 同一条微信消息两次都是同一个提交号：真的回合那一侧据此不重复起、不重复扣额度
    assert len(world.runner.jobs) == 2
    assert world.runner.jobs[0].submission_id == world.runner.jobs[1].submission_id


@pytest.mark.asyncio
async def test_a_crashing_turn_does_not_stop_the_worker(world):
    bot, remote = world.add_bot()
    world.runner.script.append(RuntimeError("boom"))
    await world.start_worker(bot)
    world.fake.inject_text(remote, "会出错的一问")
    world.fake.inject_text(remote, "正常的一问")
    await wait_for(lambda: len(remote.texts()) == 2)
    assert remote.texts() == [messages.FAILED_GENERIC, "答案是 4。"]


@pytest.mark.asyncio
async def test_plan_refusals_are_explained(world):
    bot, remote = world.add_bot()
    world.runner.script.append(TurnOutcome(status="plan", code="plan_expired"))
    await world.start_worker(bot)
    world.fake.inject_text(remote, "题目")
    await wait_for(lambda: remote.texts())
    assert remote.texts() == [messages.plan_refusal("plan_expired")]


# ---------------------------------------------------------------------------
# 微信那边出了问题
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_an_expired_wechat_login_marks_the_bot_for_a_rescan(world, mu_isolated_root):
    bot, remote = world.add_bot()
    await world.start_worker(bot)
    world.fake.expire_session(remote)
    await wait_for(lambda: store.get_bot(bot.id).state == store.STATE_NEEDS_RESCAN)
    assert store.get_bot(bot.id).error == "session-expired"
    assert "wechat_session_expired" in audit_actions(mu_isolated_root)
    await world.gateway.reconcile_once()
    assert world.gateway.running_bot_ids == frozenset()
    await world.gateway.reconcile_once()  # 不会反复重开
    assert world.gateway.running_bot_ids == frozenset()
    assert remote.stopped == 0  # 登录态都没了，不用再通知下线


@pytest.mark.asyncio
async def test_a_login_that_expires_while_answering_is_noticed_too(world):
    bot, remote = world.add_bot()
    await world.start_worker(bot)
    world.fake.fail("sendmessage", "expired", times=1)
    world.fake.inject_text(remote, "题目")
    await wait_for(lambda: store.get_bot(bot.id).state == store.STATE_NEEDS_RESCAN)


@pytest.mark.asyncio
async def test_an_unreachable_wechat_backs_off_and_recovers(world):
    bot, remote = world.add_bot()
    world.fake.fail("getupdates", "network", times=POLL_FAIL_LIMIT)
    await world.gateway.reconcile_once()
    await wait_for(lambda: store.get_bot(bot.id).error == "unreachable")
    assert store.get_bot(bot.id).state == store.STATE_ACTIVE  # 只是连不上，不用重新扫码

    await world.gateway.reconcile_once()  # 收尾这个工作协程，开始冷却
    assert world.gateway.running_bot_ids == frozenset()
    assert world.gateway._not_before[bot.id] - world.clock() == pytest.approx(COOLDOWN_BASE_S)
    await world.gateway.reconcile_once()
    assert world.gateway.running_bot_ids == frozenset()

    world.clock.advance(COOLDOWN_BASE_S + 1)
    await world.start_worker(bot)
    await wait_for(lambda: store.get_bot(bot.id).error == "")  # 第一次收消息成功就清掉
    world.fake.inject_text(remote, "恢复了吗")
    await wait_for(lambda: remote.texts())


@pytest.mark.asyncio
async def test_repeated_failures_wait_longer_each_time(world):
    bot, remote = world.add_bot()
    gaps = []
    for _ in range(3):
        world.fake.fail("getupdates", "network", times=POLL_FAIL_LIMIT)
        await world.gateway.reconcile_once()
        await wait_for(lambda: world.gateway._workers[bot.id].task.done())
        await world.gateway.reconcile_once()
        gaps.append(world.gateway._not_before[bot.id] - world.clock())
        world.clock.advance(gaps[-1] + 1)
    assert gaps == pytest.approx([30, 60, 120])


@pytest.mark.asyncio
async def test_transient_errors_below_the_limit_are_retried_quietly(world):
    bot, remote = world.add_bot()
    world.fake.fail("getupdates", "http500", times=POLL_FAIL_LIMIT - 1)
    await world.start_worker(bot)
    world.fake.inject_text(remote, "题目")
    await wait_for(lambda: remote.texts())
    assert store.get_bot(bot.id).error == ""


@pytest.mark.asyncio
async def test_a_message_sent_while_the_send_fails_is_delivered_with_the_next_one(world):
    bot, remote = world.add_bot()
    world.fake.fail("sendmessage", "ret-2", times=1)
    await world.start_worker(bot)
    world.fake.inject_text(remote, "第一问")
    await wait_for(lambda: len(world.runner.jobs) == 1)
    await wait_for(lambda: store.load_runtime_state(bot.id)["extra"].get("outbox"))
    world.fake.inject_text(remote, "第二问")
    await wait_for(lambda: len(remote.texts()) == 2)
    assert remote.texts()[0].startswith(messages.OUTBOX_PREFIX)


# ---------------------------------------------------------------------------
# 整体：启动、停止、清理
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_start_and_stop_run_the_loop_in_the_background(world):
    await world.gateway.start()
    await world.gateway.start()  # 重复启动没有副作用
    bot, remote = world.add_bot()
    await wait_for(lambda: bot.id in world.gateway.running_bot_ids)
    world.fake.inject_text(remote, "题目")
    await wait_for(lambda: remote.texts())
    await world.gateway.stop()
    assert world.gateway.running_bot_ids == frozenset()
    assert remote.stopped == 1
    await world.gateway.stop()  # 重复停止也没有副作用


@pytest.mark.asyncio
async def test_a_failing_pass_does_not_end_the_loop(world, monkeypatch):
    bot, remote = world.add_bot()
    real = store.list_bots
    calls = {"n": 0}

    def flaky(*args, **kwargs):
        calls["n"] += 1
        if calls["n"] <= 2:
            raise store.BindingStorageError("bots.json is not valid JSON")
        return real(*args, **kwargs)

    monkeypatch.setattr(store, "list_bots", flaky)
    await world.gateway.start()
    await wait_for(lambda: bot.id in world.gateway.running_bot_ids)
    assert calls["n"] >= 3


@pytest.mark.asyncio
async def test_housekeeping_clears_unconfirmed_bots_and_orphaned_state(world):
    stale, _ = world.add_bot(active=False)
    store.update_bot(stale.id, pair_attempts=0)
    # 让它「过期」：把记录的创建时间改到很早以前
    import deeptutor.multi_user.wechat_bindings as bindings

    data = bindings._load_bots()
    data["bots"][stale.id]["created_at"] = time.time() - 3600
    bindings._write_json(bindings._bots_file(), data)
    orphan = bindings._state_dir() / f"wb_{'e' * 32}.json"
    orphan.parent.mkdir(parents=True, exist_ok=True)
    orphan.write_text("{}", encoding="utf-8")

    await world.gateway.reconcile_once()
    assert store.list_bots() == []
    assert bindings._load_bots()["bots"] == {}
    assert not orphan.exists()


@pytest.mark.asyncio
async def test_housekeeping_does_not_touch_the_disk_while_the_feature_is_off(
    world, mu_isolated_root
):
    store.set_enabled(False)
    root = mu_isolated_root / "data" / "system" / "wechat"
    before = sorted(p.name for p in root.iterdir()) if root.exists() else []
    await world.gateway.reconcile_once()
    after = sorted(p.name for p in root.iterdir()) if root.exists() else []
    assert before == after


@pytest.mark.asyncio
async def test_the_worker_tells_wechat_when_it_comes_online_and_goes_offline(world):
    bot, remote = world.add_bot()
    await world.start_worker(bot)
    assert (remote.started, remote.stopped) == (1, 0)
    await world.gateway.stop()
    assert (remote.started, remote.stopped) == (1, 1)


@pytest.mark.asyncio
async def test_a_server_that_answers_polls_instantly_is_not_hammered(world):
    sleeps: list[float] = []

    async def record(seconds: float) -> None:
        sleeps.append(seconds)
        await asyncio.sleep(0.001)

    world.fake.long_poll_s = 0  # 服务端不挂住连接，立刻返回「没有新消息」
    world.gateway = WechatGateway(
        world.runner,
        client_getter=lambda: world.client,
        interval_s=0.01,
        clock=world.clock,
        worker_sleep=record,
    )
    bot, remote = world.add_bot()
    await world.start_worker(bot)
    await wait_for(lambda: len(sleeps) >= 3)
    assert all(0 < gap <= MIN_POLL_GAP_S for gap in sleeps)
    world.fake.inject_text(remote, "还能收到消息吗")
    await wait_for(lambda: remote.texts())


@pytest.mark.asyncio
async def test_the_gateway_leaves_a_heartbeat_for_the_admin_page(world):
    assert store.read_gateway_beat()["alive"] is False
    bot, remote = world.add_bot()
    await world.gateway.reconcile_once()
    first = store.read_gateway_beat()
    assert first["alive"] is True and first["running"] == 1
    store.remove_bot(bot.id)
    await world.gateway.reconcile_once()  # 连着的数变了，马上再写一次
    assert store.read_gateway_beat()["running"] == 0


@pytest.mark.asyncio
async def test_there_is_no_heartbeat_while_the_feature_is_off(world, mu_isolated_root):
    store.set_enabled(False)
    await world.gateway.reconcile_once()
    assert not (store.wechat_root() / "gateway.json").exists()
    assert store.read_gateway_beat()["alive"] is False


# ---------------------------------------------------------------------------
# 家长机器人：经过网关的整条路
# ---------------------------------------------------------------------------


def beijing_ts(year, month, day, hour=0, minute=0) -> float:
    return datetime(year, month, day, hour, minute, tzinfo=LOCAL_TZ).timestamp()


def next_sunday_evening(after: float) -> float:
    """``after`` 之后第一个「周日 20:00（北京时间）」，Unix 秒。"""
    from datetime import timedelta

    local = datetime.fromtimestamp(after, LOCAL_TZ)
    day = local + timedelta(days=(6 - local.weekday()) % 7)
    moment = day.replace(hour=20, minute=0, second=0, microsecond=0)
    if moment <= local:
        moment += timedelta(days=7)
    return moment.timestamp()


@pytest.mark.asyncio
async def test_a_parent_goes_from_hello_to_agreement_to_report_and_the_model_is_never_asked(
    world, mu_isolated_root
):
    bot, remote = world.add_bot(owner=PARENT, role=store.ROLE_PARENT, active=False)
    await world.start_worker(bot)

    world.fake.inject_text(remote, "你好")
    await wait_for(lambda: len(remote.texts()) == 1)
    assert remote.texts()[0] == parent_texts.intro("stu")
    assert store.get_bot(bot.id).state == store.STATE_PENDING

    world.fake.inject_text(remote, "同意")
    await wait_for(lambda: len(remote.texts()) == 3)
    assert remote.texts()[1:] == [parent_texts.AGREED, render(CANNED_REPORT)]
    assert store.get_bot(bot.id).state == store.STATE_ACTIVE
    assert store.get_bot(bot.id).consent_at > 0

    world.fake.inject_text(remote, "学习情况")
    await wait_for(lambda: len(remote.texts()) == 4)
    assert remote.texts()[3] == render(CANNED_REPORT)

    assert world.runner.jobs == []  # 家长的话从来不问模型，也就不花学生的额度
    assert world.report_calls == [world.student, world.student]
    assert "wechat_parent_agreed" in audit_actions(mu_isolated_root)


@pytest.mark.asyncio
async def test_the_student_and_the_parent_of_one_account_run_side_by_side(world):
    student_bot, student_remote = world.add_bot()
    parent_bot, parent_remote = world.add_bot(owner=PARENT, role=store.ROLE_PARENT)
    await world.gateway.reconcile_once()
    await wait_for(lambda: world.gateway.running_bot_ids == {student_bot.id, parent_bot.id})

    world.fake.inject_text(parent_remote, "情况")
    world.fake.inject_text(student_remote, "1+1 等于几？")
    await wait_for(lambda: student_remote.texts() and parent_remote.texts())
    assert parent_remote.texts() == [render(CANNED_REPORT)]
    assert student_remote.texts() == ["答案是 4。"]
    assert [job.text for job in world.runner.jobs] == ["1+1 等于几？"]  # 只有学生的问题进了模型


@pytest.mark.asyncio
async def test_a_stranger_cannot_read_a_report_through_a_parent_bot(world):
    bot, remote = world.add_bot(owner=PARENT, role=store.ROLE_PARENT)
    await world.start_worker(bot)
    world.fake.inject_text(remote, "情况", from_user="wx-stranger")
    world.fake.inject_text(remote, "情况")
    await wait_for(lambda: remote.texts())
    assert remote.texts(to_user="wx-stranger") == []
    assert world.report_calls == [world.student]  # 只有主人那一条被答了


@pytest.mark.asyncio
async def test_declining_in_wechat_removes_the_bot_and_the_worker_goes_away(world):
    bot, remote = world.add_bot(owner=PARENT, role=store.ROLE_PARENT, active=False)
    await world.start_worker(bot)
    world.fake.inject_text(remote, "你好")
    await wait_for(lambda: len(remote.texts()) == 1)
    world.fake.inject_text(remote, "取消")
    await wait_for(lambda: store.get_bot(bot.id) is None)
    await wait_for(lambda: world.gateway._workers[bot.id].task.done())
    await world.gateway.reconcile_once()
    assert world.gateway.running_bot_ids == frozenset()
    assert remote.texts()[-1] == parent_texts.DECLINED
    assert remote.stopped == 1  # 机器人下线时告诉了微信
    assert store.list_bots(student_id=world.student) == []


@pytest.mark.asyncio
async def test_unbinding_in_wechat_frees_the_slot_for_another_parent(world):
    bot, remote = world.add_bot(owner=PARENT, role=store.ROLE_PARENT)
    await world.start_worker(bot)
    world.fake.inject_text(remote, "取消连接")
    await wait_for(lambda: store.get_bot(bot.id) is None)
    assert remote.texts() == [parent_texts.UNBOUND]
    # 名额空出来了：还能再连两位家长
    for owner in ("wx-parent-a", "wx-parent-b"):
        world.add_bot(owner=owner, role=store.ROLE_PARENT, active=False)
    assert len(store.list_bots(student_id=world.student)) == 2


@pytest.mark.asyncio
async def test_a_disabled_student_stops_the_parents_bot_too(world):
    bot, remote = world.add_bot(owner=PARENT, role=store.ROLE_PARENT)
    await world.start_worker(bot)
    set_disabled("stu", True)
    await world.gateway.reconcile_once()
    assert world.gateway.running_bot_ids == frozenset()


@pytest.mark.asyncio
async def test_the_weekly_report_is_pushed_by_the_worker_on_sunday_evening(world):
    due = next_sunday_evening(time.time() + 9 * 86400)  # 离连接时间远，不会被「刚连接」挡掉
    world.clock.now = due - 3600
    bot, remote = world.add_bot(owner=PARENT, role=store.ROLE_PARENT)
    await world.start_worker(bot)
    world.fake.inject_text(remote, "情况")
    await wait_for(lambda: len(remote.texts()) == 1)

    world.clock.now = due + 300  # 周日晚上 8 点过了
    await wait_for(lambda: len(remote.texts()) == 2)
    assert remote.texts()[1] == render(CANNED_REPORT, weekly=True)
    assert remote.texts()[1].startswith(parent_texts.WEEKLY_HEADER)
    await wait_for(lambda: store.load_runtime_state(bot.id)["extra"].get("weekly_for") == int(due))

    await asyncio.sleep(0.15)  # 之后每一轮收消息都不会再推
    assert len(remote.texts()) == 2


@pytest.mark.asyncio
async def test_a_restart_does_not_send_the_weekly_report_a_second_time(world):
    due = next_sunday_evening(time.time() + 9 * 86400)
    world.clock.now = due - 3600
    bot, remote = world.add_bot(owner=PARENT, role=store.ROLE_PARENT)
    await world.start_worker(bot)
    world.fake.inject_text(remote, "情况")
    await wait_for(lambda: len(remote.texts()) == 1)
    world.clock.now = due + 300
    await wait_for(lambda: len(remote.texts()) == 2)
    await wait_for(lambda: store.load_runtime_state(bot.id)["extra"].get("weekly_for") == int(due))
    await world.gateway.stop()

    world.gateway = WechatGateway(
        world.runner,
        client_getter=lambda: world.client,
        interval_s=0.01,
        clock=world.clock,
        worker_sleep=no_sleep,
        report_builder=world.build_report,
    )
    await world.start_worker(bot)
    await asyncio.sleep(0.15)
    assert len(remote.texts()) == 2


@pytest.mark.asyncio
async def test_an_expired_login_found_while_pushing_marks_the_bot_for_a_new_scan(
    world, mu_isolated_root
):
    due = next_sunday_evening(time.time() + 9 * 86400)
    world.clock.now = due - 3600
    bot, remote = world.add_bot(owner=PARENT, role=store.ROLE_PARENT)
    await world.start_worker(bot)
    world.fake.inject_text(remote, "情况")
    await wait_for(lambda: len(remote.texts()) == 1)

    world.fake.fail("sendmessage", "expired")
    world.clock.now = due + 300
    await wait_for(lambda: store.get_bot(bot.id).state == store.STATE_NEEDS_RESCAN)
    await wait_for(lambda: world.gateway._workers[bot.id].task.done())
    assert "wechat_session_expired" in audit_actions(mu_isolated_root)
