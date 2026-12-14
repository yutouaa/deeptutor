"""微信机器人绑定流程：规则在向微信要二维码之前就挡住，扫码状态逐步推进，解绑只能解自己的。"""

from __future__ import annotations

import json

import pytest

from deeptutor.multi_user import wechat_bindings as store
from deeptutor.multi_user.identity import save_user
from deeptutor.services.wechat import binding
from deeptutor.services.wechat.ilink import ILinkClient
from tests.services.wechat.fake_ilink import FakeILink


@pytest.fixture
def world(mu_isolated_root):
    admin = save_user("admin", "not-a-real-hash", role="admin")
    student = save_user("stu", "not-a-real-hash", preset="student")
    other = save_user("stu2", "not-a-real-hash", preset="student")
    ordinary = save_user("plain", "not-a-real-hash")
    fake = FakeILink()

    class World:
        pass

    w = World()
    w.fake = fake
    w.client = ILinkClient(http=fake.client(), send_retry_delays_s=(0, 0))
    w.admin, w.student, w.other, w.ordinary = (
        admin["id"],
        student["id"],
        other["id"],
        ordinary["id"],
    )
    store.set_enabled(True)
    binding.reset_throttle()
    return w


async def start(w, role=store.ROLE_STUDENT, student=None, **kwargs):
    kwargs.setdefault("guardian_confirmed", role == store.ROLE_STUDENT)
    return await binding.begin(student or w.student, role, client=w.client, **kwargs)


async def poll(w, session_id, student=None):
    return await binding.poll(student or w.student, session_id, client=w.client)


def qrcode_of(w, session_id: str) -> str:
    return store.get_session(session_id, w.student).qrcode


def audit_actions(root) -> list[str]:
    path = root / "data" / "system" / "audit" / "usage.jsonl"
    if not path.exists():
        return []
    return [json.loads(line)["action"] for line in path.read_text(encoding="utf-8").splitlines()]


# ---------------------------------------------------------------------------
# begin：规则
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_nothing_starts_while_the_switch_is_off(world):
    store.set_enabled(False)
    with pytest.raises(binding.BindingRefused) as caught:
        await start(world)
    assert caught.value.code == "disabled"
    assert world.fake.requests == []


@pytest.mark.asyncio
@pytest.mark.parametrize("who", ["admin", "ordinary", "missing"])
async def test_only_enabled_student_accounts_can_bind(world, who):
    student_id = {"admin": world.admin, "ordinary": world.ordinary, "missing": "u_" + "9" * 32}[who]
    with pytest.raises(binding.BindingRefused) as caught:
        await start(world, student=student_id)
    assert caught.value.code == "not_student"
    assert world.fake.requests == []


@pytest.mark.asyncio
async def test_a_disabled_student_cannot_bind(world):
    from deeptutor.multi_user.identity import set_disabled

    set_disabled("stu", True)
    with pytest.raises(binding.BindingRefused) as caught:
        await start(world)
    assert caught.value.code == "not_student"


@pytest.mark.asyncio
async def test_the_student_bot_needs_a_guardian_unless_a_parent_already_agreed(world):
    with pytest.raises(binding.BindingRefused) as caught:
        await start(world, guardian_confirmed=False)
    assert caught.value.code == "guardian_required"
    assert world.fake.requests == []

    # 家长机器人绑好并回复过同意，学生机器人就不用再勾选。
    parent = store.create_bot(
        student_id=world.student,
        role=store.ROLE_PARENT,
        token="t",
        ilink_bot_id="b",
        owner_id="wx-p",
        base_url="https://ilinkai.weixin.qq.com/",
        label="妈妈",
    )
    assert binding.overview(world.student)["guardian_confirmation_needed"] is True
    store.update_bot(parent.id, consent_at=1.0)
    store.activate_bot(parent.id)
    assert binding.overview(world.student)["guardian_confirmation_needed"] is False
    began = await start(world, guardian_confirmed=False)
    assert store.get_session(began.session_id, world.student).guardian_via == "parent"


@pytest.mark.asyncio
async def test_a_pending_parent_bot_does_not_count_as_a_guardian(world):
    store.create_bot(
        student_id=world.student,
        role=store.ROLE_PARENT,
        token="t",
        ilink_bot_id="b",
        owner_id="wx-p",
        base_url="https://ilinkai.weixin.qq.com/",
    )
    with pytest.raises(binding.BindingRefused) as caught:
        await start(world, guardian_confirmed=False)
    assert caught.value.code == "guardian_required"


@pytest.mark.asyncio
async def test_a_full_slot_is_refused_before_asking_wechat_for_a_code(world):
    store.create_bot(
        student_id=world.student,
        role=store.ROLE_STUDENT,
        token="t",
        ilink_bot_id="b",
        owner_id="wx-s",
        base_url="https://ilinkai.weixin.qq.com/",
    )
    with pytest.raises(binding.BindingRefused) as caught:
        await start(world)
    assert caught.value.code == "slot_taken"
    for n in range(store.MAX_PARENT_BOTS):
        store.create_bot(
            student_id=world.student,
            role=store.ROLE_PARENT,
            token=f"t{n}",
            ilink_bot_id=f"b{n}",
            owner_id=f"wx-p{n}",
            base_url="https://ilinkai.weixin.qq.com/",
        )
    with pytest.raises(binding.BindingRefused) as caught:
        await start(world, role=store.ROLE_PARENT)
    assert caught.value.code == "slot_taken"
    assert world.fake.calls("get_bot_qrcode") == []


@pytest.mark.asyncio
async def test_replacing_needs_a_bot_of_the_same_student_and_role(world):
    old = store.create_bot(
        student_id=world.student,
        role=store.ROLE_STUDENT,
        token="t",
        ilink_bot_id="b",
        owner_id="wx-s",
        base_url="https://ilinkai.weixin.qq.com/",
    )
    store.mark_needs_rescan(old.id)
    began = await start(world, replace_bot_id=old.id)
    assert store.get_session(began.session_id, world.student).replace_bot_id == old.id
    with pytest.raises(binding.BindingRefused) as caught:
        await start(world, role=store.ROLE_PARENT, replace_bot_id=old.id)
    assert caught.value.code == "unknown_replace"
    with pytest.raises(binding.BindingRefused):
        await start(world, student=world.other, replace_bot_id=old.id)


@pytest.mark.asyncio
async def test_begin_hands_back_a_drawable_code_and_the_pairing_code(world, mu_isolated_root):
    began = await start(world)
    assert began.qr_url.startswith("https://liteapp.weixin.qq.com/")
    assert "<svg" in began.qr_svg
    assert len(began.pair_code) == 4 and began.pair_code.isdigit()
    assert began.expires_at
    sent = world.fake.qr_begin_bodies[0]
    assert sent == {"local_token_list": []}
    assert "wechat_bind_started" in audit_actions(mu_isolated_root)
    parent = await start(world, role=store.ROLE_PARENT, label="妈妈")
    assert parent.pair_code == ""


@pytest.mark.asyncio
async def test_existing_tokens_of_the_same_student_go_with_the_request(world):
    store.create_bot(
        student_id=world.student,
        role=store.ROLE_PARENT,
        token="parent-token",
        ilink_bot_id="b",
        owner_id="wx-p",
        base_url="https://ilinkai.weixin.qq.com/",
    )
    store.create_bot(
        student_id=world.other,
        role=store.ROLE_PARENT,
        token="stranger-token",
        ilink_bot_id="b2",
        owner_id="wx-q",
        base_url="https://ilinkai.weixin.qq.com/",
    )
    await start(world, role=store.ROLE_PARENT)
    assert world.fake.qr_begin_bodies[0]["local_token_list"] == ["parent-token"]


@pytest.mark.asyncio
async def test_too_many_codes_in_an_hour_are_refused(world):
    for _ in range(binding.BEGIN_LIMIT):
        await start(world, role=store.ROLE_PARENT)
    with pytest.raises(binding.BindingRefused) as caught:
        await start(world, role=store.ROLE_PARENT)
    assert caught.value.code == "too_many"
    await start(world, role=store.ROLE_PARENT, student=world.other)  # 别的学生不受影响


# ---------------------------------------------------------------------------
# poll：扫码到绑定
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_scan_to_a_pending_student_bot(world, mu_isolated_root):
    began = await start(world)
    qrcode = qrcode_of(world, began.session_id)
    assert (await poll(world, began.session_id)).status == "waiting"
    world.fake.scan(qrcode, owner_id="wx-student")
    assert (await poll(world, began.session_id)).status == "scanned"
    fake_bot = world.fake.confirm(qrcode)
    result = await poll(world, began.session_id)
    assert result.status == "connected"
    assert result.bot["state"] == store.STATE_PENDING
    assert result.bot["pair_code"] == began.pair_code
    assert "token" not in json.dumps(result.bot)

    [bot] = store.list_bots(student_id=world.student)
    assert (bot.token, bot.owner_id, bot.ilink_bot_id) == (
        fake_bot.token,
        "wx-student",
        fake_bot.bot_id,
    )
    assert (bot.guardian_via, bot.role) == ("web", store.ROLE_STUDENT)
    assert store.get_session(began.session_id, world.student) is None
    assert (await poll(world, began.session_id)).status == "gone"
    assert "wechat_bound" in audit_actions(mu_isolated_root)


@pytest.mark.asyncio
async def test_a_parent_scan_keeps_the_label_and_has_no_pairing_code(world):
    began = await start(world, role=store.ROLE_PARENT, label=" 爸爸 ")
    qrcode = qrcode_of(world, began.session_id)
    world.fake.scan(qrcode, owner_id="wx-dad")
    world.fake.confirm(qrcode)
    result = await poll(world, began.session_id)
    assert result.status == "connected" and result.bot["label"] == "爸爸"
    assert "pair_code" not in result.bot


@pytest.mark.asyncio
async def test_a_verification_code_goes_with_the_next_poll_and_is_used_once(world):
    began = await start(world)
    qrcode = qrcode_of(world, began.session_id)
    world.fake.scan(qrcode)
    world.fake.require_verify(qrcode, "654321")
    assert (await poll(world, began.session_id)).status == "need_verifycode"
    assert binding.submit_verify_code(world.student, began.session_id, " 000-000 ") is True
    assert (await poll(world, began.session_id)).status == "need_verifycode"  # 码不对，还要
    assert store.get_session(began.session_id, world.student).verify_code == ""
    assert binding.submit_verify_code(world.student, began.session_id, "654321")
    assert (await poll(world, began.session_id)).status == "scanned"
    assert world.fake.qrs[qrcode].polled_with[-2:] == ["000000", "654321"]
    assert binding.submit_verify_code(world.student, "ws_" + "0" * 32, "1") is False
    assert binding.submit_verify_code(world.student, began.session_id, " - ") is False


@pytest.mark.asyncio
async def test_redirect_moves_the_poll_host(world):
    began = await start(world)
    qrcode = qrcode_of(world, began.session_id)
    world.fake.scan(qrcode, redirect_host="hz.weixin.qq.com")
    assert (await poll(world, began.session_id)).status == "scanned"
    assert (
        store.get_session(began.session_id, world.student).base_url == "https://hz.weixin.qq.com/"
    )
    await poll(world, began.session_id)
    assert world.fake.calls("get_qrcode_status")[-1].url.startswith("https://hz.weixin.qq.com/")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("server_status", "expected"),
    [
        ("expired", "expired"),
        ("verify_code_blocked", "blocked"),
        ("binded_redirect", "already_bound"),
    ],
)
async def test_final_states_end_the_session(world, server_status, expected):
    began = await start(world)
    world.fake.set_qr_status(qrcode_of(world, began.session_id), server_status)
    assert (await poll(world, began.session_id)).status == expected
    assert store.get_session(began.session_id, world.student) is None


@pytest.mark.asyncio
async def test_a_session_runs_out_after_five_minutes(world):
    began = await start(world)
    late = store.get_session(began.session_id, world.student).expires_at + 1
    result = await binding.poll(world.student, began.session_id, client=world.client, now=late)
    assert result.status == "expired"
    assert world.fake.calls("get_qrcode_status") == []
    assert store.get_session(began.session_id, world.student) is None


@pytest.mark.asyncio
async def test_small_network_trouble_keeps_the_code_alive_but_real_errors_end_it(world):
    began = await start(world)
    world.fake.fail("get_qrcode_status", "network")
    assert (await poll(world, began.session_id)).status == "waiting"
    world.fake.fail("get_qrcode_status", "http500")
    assert (await poll(world, began.session_id)).status == "waiting"
    assert store.get_session(began.session_id, world.student) is not None

    qrcode = qrcode_of(world, began.session_id)
    world.fake.set_qr_status(qrcode, "confirmed")  # 没有令牌的确认：协议错误
    result = await poll(world, began.session_id)
    assert (result.status, result.error) == ("failed", "incomplete-login")
    assert store.get_session(began.session_id, world.student) is None


@pytest.mark.asyncio
async def test_a_wechat_account_that_is_already_a_bot_cannot_be_bound_twice(world):
    other = await start(world, student=world.other)
    qr_other = store.get_session(other.session_id, world.other).qrcode
    world.fake.scan(qr_other, owner_id="wx-same")
    world.fake.confirm(qr_other)
    assert (await poll(world, other.session_id, student=world.other)).status == "connected"

    began = await start(world)
    qrcode = qrcode_of(world, began.session_id)
    world.fake.scan(qrcode, owner_id="wx-same")
    world.fake.confirm(qrcode)
    result = await poll(world, began.session_id)
    assert (result.status, result.error) == ("failed", "owner_in_use")
    assert store.list_bots(student_id=world.student) == []


@pytest.mark.asyncio
async def test_one_student_cannot_poll_or_cancel_anothers_code(world):
    began = await start(world)
    assert (await poll(world, began.session_id, student=world.other)).status == "gone"
    assert binding.cancel(world.other, began.session_id) is False
    assert store.get_session(began.session_id, world.student) is not None
    assert binding.cancel(world.student, began.session_id) is True
    assert (await poll(world, began.session_id)).status == "gone"


@pytest.mark.asyncio
async def test_turning_the_switch_off_mid_scan_stops_the_scan(world):
    began = await start(world)
    qrcode = qrcode_of(world, began.session_id)
    world.fake.scan(qrcode)
    world.fake.confirm(qrcode)
    store.set_enabled(False)
    result = await poll(world, began.session_id)
    assert (result.status, result.error) == ("failed", "disabled")
    assert store.list_bots() == []


@pytest.mark.asyncio
async def test_rescan_replaces_the_expired_bot(world):
    first = await start(world)
    qrcode = qrcode_of(world, first.session_id)
    world.fake.scan(qrcode, owner_id="wx-student")
    world.fake.confirm(qrcode)
    await poll(world, first.session_id)
    [old] = store.list_bots(student_id=world.student)
    store.activate_bot(old.id)
    store.mark_needs_rescan(old.id)

    second = await start(world, replace_bot_id=old.id)
    qr2 = qrcode_of(world, second.session_id)
    world.fake.scan(qr2, owner_id="wx-student")
    world.fake.confirm(qr2)
    assert (await poll(world, second.session_id)).status == "connected"
    [new] = store.list_bots(student_id=world.student)
    assert new.id != old.id and new.state == store.STATE_PENDING


@pytest.mark.asyncio
async def test_rescanning_your_own_student_bot_needs_no_new_guardian_tick(world):
    old = store.create_bot(
        student_id=world.student,
        role=store.ROLE_STUDENT,
        token="old-token",
        ilink_bot_id="b",
        owner_id="wx-student",
        base_url="https://ilinkai.weixin.qq.com/",
        guardian_via="web",
    )
    store.activate_bot(old.id)
    store.mark_needs_rescan(old.id)
    began = await binding.begin(
        world.student,
        store.ROLE_STUDENT,
        replace_bot_id=old.id,
        guardian_confirmed=False,
        client=world.client,
    )
    assert store.get_session(began.session_id, world.student).guardian_via == "web"


@pytest.mark.asyncio
async def test_a_rescan_of_a_bot_with_no_recorded_guardian_asks_again(world):
    old = store.create_bot(
        student_id=world.student,
        role=store.ROLE_STUDENT,
        token="old-token",
        ilink_bot_id="b",
        owner_id="wx-student",
        base_url="https://ilinkai.weixin.qq.com/",
    )
    store.mark_needs_rescan(old.id)
    with pytest.raises(binding.BindingRefused) as caught:
        await binding.begin(
            world.student,
            store.ROLE_STUDENT,
            replace_bot_id=old.id,
            guardian_confirmed=False,
            client=world.client,
        )
    assert caught.value.code == "guardian_required"


@pytest.mark.asyncio
async def test_the_replaced_and_expired_tokens_are_not_sent_with_a_rescan(world):
    old = store.create_bot(
        student_id=world.student,
        role=store.ROLE_STUDENT,
        token="dead-token",
        ilink_bot_id="b",
        owner_id="wx-student",
        base_url="https://ilinkai.weixin.qq.com/",
        guardian_via="web",
    )
    store.mark_needs_rescan(old.id)
    store.create_bot(
        student_id=world.student,
        role=store.ROLE_PARENT,
        token="parent-token",
        ilink_bot_id="b2",
        owner_id="wx-parent",
        base_url="https://ilinkai.weixin.qq.com/",
    )
    await start(world, replace_bot_id=old.id)
    assert world.fake.qr_begin_bodies[0]["local_token_list"] == ["parent-token"]


# ---------------------------------------------------------------------------
# 解绑
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_unbinding_removes_the_record_and_tells_wechat(world, mu_isolated_root):
    fake_bot = world.fake.new_bot("wx-s")
    bot = store.create_bot(
        student_id=world.student,
        role=store.ROLE_STUDENT,
        token=fake_bot.token,
        ilink_bot_id="b",
        owner_id="wx-s",
        base_url="https://ilinkai.weixin.qq.com/",
    )
    store.activate_bot(bot.id)
    assert await binding.unbind(bot.id, student_id=world.other, client=world.client) is False
    assert store.get_bot(bot.id) is not None
    assert await binding.unbind(bot.id, student_id=world.student, client=world.client) is True
    assert store.get_bot(bot.id) is None
    assert fake_bot.stopped == 1
    assert "wechat_unbound" in audit_actions(mu_isolated_root)
    assert await binding.unbind(bot.id, client=world.client) is False


@pytest.mark.asyncio
async def test_unbinding_still_works_when_wechat_cannot_be_reached(world):
    fake_bot = world.fake.new_bot("wx-s")
    bot = store.create_bot(
        student_id=world.student,
        role=store.ROLE_PARENT,
        token=fake_bot.token,
        ilink_bot_id="b",
        owner_id="wx-s",
        base_url="https://ilinkai.weixin.qq.com/",
    )
    world.fake.fail("notifystop", "network")
    assert await binding.unbind(bot.id, reason="admin", client=world.client) is True
    assert store.get_bot(bot.id) is None


@pytest.mark.asyncio
async def test_unbinding_an_expired_login_does_not_call_wechat(world):
    bot = store.create_bot(
        student_id=world.student,
        role=store.ROLE_STUDENT,
        token="dead",
        ilink_bot_id="b",
        owner_id="wx-s",
        base_url="https://ilinkai.weixin.qq.com/",
    )
    store.mark_needs_rescan(bot.id)
    assert await binding.unbind(bot.id, student_id=world.student, client=world.client) is True
    assert world.fake.requests == []


def test_overview_has_no_secrets(world):
    bot = store.create_bot(
        student_id=world.student,
        role=store.ROLE_STUDENT,
        token="never-show",
        ilink_bot_id="b-secret",
        owner_id="wx-secret",
        base_url="https://ilinkai.weixin.qq.com/",
    )
    view = binding.overview(world.student)
    flat = json.dumps(view)
    assert "never-show" not in flat and "wx-secret" not in flat and "b-secret" not in flat
    assert view["enabled"] is True and view["max_parent_bots"] == 2
    assert view["bots"][0]["pair_code"] == bot.pair_code
