"""微信机器人绑定记录：名额、唯一微信、确认流程、权限、并发和损坏文件。"""

from __future__ import annotations

import json
import stat
import threading

import pytest

from deeptutor.multi_user import wechat_bindings as wb

STUDENT = "u_" + "a" * 32
OTHER = "u_" + "b" * 32


@pytest.fixture(autouse=True)
def _enabled():
    wb.set_enabled(True)


def make(student: str = STUDENT, role: str = wb.ROLE_STUDENT, owner: str = "wx-1", **kwargs):
    defaults = {
        "token": f"tok-{owner}",
        "ilink_bot_id": f"bot-{owner}",
        "base_url": "https://ilinkai.weixin.qq.com/",
    }
    return wb.create_bot(student_id=student, role=role, owner_id=owner, **{**defaults, **kwargs})


# ---------------------------------------------------------------------------
# 总开关和文件权限
# ---------------------------------------------------------------------------


def test_the_master_switch_defaults_to_off_and_blocks_new_bots(tmp_path):
    (wb.wechat_root() / "bots.json").unlink(missing_ok=True)
    assert wb.is_enabled() is False
    with pytest.raises(wb.BindingError) as caught:
        make()
    assert caught.value.code == "disabled"
    wb.set_enabled(True)
    assert wb.is_enabled() is True
    make()
    wb.set_enabled(False)
    assert wb.is_enabled() is False
    assert len(wb.list_bots()) == 1  # 关开关不删已有的记录


def test_records_are_private_to_the_server_user():
    bot = make()
    wb.save_runtime_state(bot.id, {"cursor": "9"})
    assert stat.S_IMODE(wb.wechat_root().stat().st_mode) == 0o700
    for name in ("bots.json", f"state/{bot.id}.json"):
        assert stat.S_IMODE((wb.wechat_root() / name).stat().st_mode) == 0o600, name


# ---------------------------------------------------------------------------
# 名额
# ---------------------------------------------------------------------------


def test_one_student_bot_and_two_parent_bots_per_account():
    make(owner="wx-s")
    with pytest.raises(wb.BindingError) as caught:
        make(owner="wx-s2")
    assert caught.value.code == "slot_taken"

    make(role=wb.ROLE_PARENT, owner="wx-p1", label="妈妈")
    make(role=wb.ROLE_PARENT, owner="wx-p2", label="爸爸")
    with pytest.raises(wb.BindingError) as caught:
        make(role=wb.ROLE_PARENT, owner="wx-p3")
    assert caught.value.code == "slot_taken"
    # 另一个学生有自己的名额。
    make(student=OTHER, owner="wx-o")
    assert {b.role for b in wb.list_bots(student_id=STUDENT)} == {wb.ROLE_STUDENT, wb.ROLE_PARENT}
    assert len(wb.list_bots(student_id=OTHER)) == 1


def test_a_wechat_account_can_only_be_one_bot():
    make(owner="wx-same")
    with pytest.raises(wb.BindingError) as caught:
        make(student=OTHER, owner="wx-same")
    assert caught.value.code == "owner_in_use"
    with pytest.raises(wb.BindingError) as caught:
        make(role=wb.ROLE_PARENT, owner="wx-same")  # 同一个学生也不行
    assert caught.value.code == "owner_in_use"


def test_replacing_a_bot_after_the_login_expired():
    old = make(owner="wx-1")
    wb.mark_needs_rescan(old.id)
    wb.save_runtime_state(old.id, {"cursor": "5"})
    new = make(owner="wx-1", token="fresh", replace_bot_id=old.id)
    assert new.id != old.id
    assert [b.id for b in wb.list_bots()] == [new.id]
    assert wb.get_bot(old.id) is None
    assert wb.load_runtime_state(old.id)["cursor"] == ""  # 旧的运行状态一起清掉
    # 换成别的微信也可以，但只能换自己名下同角色的。
    third = make(owner="wx-new", replace_bot_id=new.id)
    assert third.owner_id == "wx-new"
    for bad in ({"student": OTHER, "owner": "wx-9"}, {"role": wb.ROLE_PARENT, "owner": "wx-8"}):
        with pytest.raises(wb.BindingError) as caught:
            make(replace_bot_id=third.id, **bad)
        assert caught.value.code == "unknown_replace"
    with pytest.raises(wb.BindingError):
        make(owner="wx-7", replace_bot_id="wb_" + "0" * 32)


def test_unknown_role_is_refused():
    with pytest.raises(wb.BindingError) as caught:
        make(role="teacher")
    assert caught.value.code == "bad_role"


def test_two_scans_at_once_cannot_both_take_the_single_student_slot():
    results: list[str] = []
    barrier = threading.Barrier(6)

    def attempt(n: int) -> None:
        barrier.wait()
        try:
            make(owner=f"wx-race-{n}")
            results.append("ok")
        except wb.BindingError as exc:
            results.append(exc.code)

    threads = [threading.Thread(target=attempt, args=(n,)) for n in range(6)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert results.count("ok") == 1 and results.count("slot_taken") == 5
    assert len(wb.list_bots()) == 1


# ---------------------------------------------------------------------------
# 确认流程
# ---------------------------------------------------------------------------


def test_a_new_student_bot_is_pending_with_a_pairing_code():
    bot = make(pair_code="4821", guardian_via="web", now=1000.0)
    assert (bot.state, bot.pair_code, bot.pair_attempts) == (wb.STATE_PENDING, "4821", 0)
    assert bot.pair_expires_at == 1000.0 + wb.PENDING_TTL_S[wb.ROLE_STUDENT]
    assert (bot.guardian_via, bot.guardian_at) == ("web", 1000.0)
    generated = make(student=OTHER, owner="wx-2")
    assert len(generated.pair_code) == 4 and generated.pair_code.isdigit()
    parent = make(role=wb.ROLE_PARENT, owner="wx-p", label="妈妈")
    assert parent.pair_code == "" and parent.state == wb.STATE_PENDING


def test_unconfirmed_bots_time_out_and_are_pruned():
    student = make(owner="wx-s", now=1000.0)
    parent = make(role=wb.ROLE_PARENT, owner="wx-p", now=1000.0)
    wb.save_runtime_state(student.id, {"cursor": "1"})
    after_student_ttl = 1000.0 + wb.PENDING_TTL_S[wb.ROLE_STUDENT] + 1
    assert [b.id for b in wb.list_bots(now=after_student_ttl)] == [parent.id]
    assert wb.pending_expired(student, after_student_ttl)
    assert wb.prune_expired(after_student_ttl) == [student.id]
    assert wb.load_runtime_state(student.id)["cursor"] == ""
    assert wb.prune_expired(after_student_ttl) == []
    later = 1000.0 + wb.PENDING_TTL_S[wb.ROLE_PARENT] + 1
    assert wb.prune_expired(later) == [parent.id]
    # 过期的名额马上能再用。
    make(owner="wx-new", now=later)


def test_activation_clears_the_pairing_code():
    bot = make(pair_code="1111")
    activated = wb.activate_bot(bot.id, now=2000.0)
    assert activated is not None
    assert (activated.state, activated.activated_at, activated.pair_code) == (
        wb.STATE_ACTIVE,
        2000.0,
        "",
    )
    assert not wb.pending_expired(activated, 10**12)  # 已激活的不会超时


def test_five_wrong_codes_revoke_the_bot():
    bot = make(pair_code="1111")
    for expected in (1, 2, 3, 4):
        after = wb.record_pair_failure(bot.id)
        assert after is not None and after.pair_attempts == expected
    assert wb.record_pair_failure(bot.id) is None
    assert wb.get_bot(bot.id) is None
    assert wb.record_pair_failure(bot.id) is None  # 已经没了，再报一次也不出错
    make(owner="wx-again")  # 名额空出来了


def test_unknown_fields_are_not_accepted_in_updates():
    bot = make()
    with pytest.raises(ValueError):
        wb.update_bot(bot.id, token="stolen")
    with pytest.raises(ValueError):
        wb.update_bot(bot.id, state="weird")
    assert wb.update_bot("wb_" + "1" * 32, error="x") is None


def test_needs_rescan_keeps_the_record_and_the_slot():
    bot = make()
    wb.activate_bot(bot.id)
    marked = wb.mark_needs_rescan(bot.id, "session-expired")
    assert marked is not None and (marked.state, marked.error) == (
        wb.STATE_NEEDS_RESCAN,
        "session-expired",
    )
    with pytest.raises(wb.BindingError):
        make(owner="wx-2")  # 名额还被占着，要用 replace_bot_id 来换


def test_activity_is_written_at_most_once_a_minute():
    bot = make()
    wb.touch(bot.id, inbound=True, now=5000.0)
    wb.touch(bot.id, inbound=True, now=5030.0)
    wb.touch(bot.id, outbound=True, now=5031.0)
    after = wb.get_bot(bot.id)
    assert after is not None
    assert (after.last_inbound_at, after.last_outbound_at) == (5000.0, 5031.0)
    wb.touch(bot.id, inbound=True, now=5061.0)
    refreshed = wb.get_bot(bot.id)
    assert refreshed is not None and refreshed.last_inbound_at == 5061.0
    wb.touch("wb_" + "2" * 32, inbound=True)  # 不存在的机器人：什么也不发生


# ---------------------------------------------------------------------------
# 对外的视图
# ---------------------------------------------------------------------------


def test_the_public_view_has_no_secrets():
    bot = make(pair_code="9999", owner="wx-secret-owner", token="very-secret-token")
    view = bot.public()
    flat = json.dumps(view)
    for secret in ("very-secret-token", "wx-secret-owner", "bot-wx-secret-owner", "ilinkai"):
        assert secret not in flat
    assert "pair_code" not in view
    assert bot.public(include_pair_code=True)["pair_code"] == "9999"
    active = wb.activate_bot(bot.id)
    assert active is not None and "pair_code" not in active.public(include_pair_code=True)
    assert "very-secret-token" not in repr(bot) and "wx-secret-owner" not in repr(bot)


def test_parent_labels_are_cleaned():
    assert wb.clean_label("  妈妈\n\t ") == "妈妈"
    assert wb.clean_label("x" * 50) == "x" * wb.MAX_LABEL_CHARS
    assert wb.clean_label(None) == ""
    parent = make(role=wb.ROLE_PARENT, owner="wx-p", label="爸爸\x00\x07")
    assert parent.label == "爸爸"
    student = make(owner="wx-s", label="不该有称呼")
    assert student.label == ""


# ---------------------------------------------------------------------------
# 二维码登录
# ---------------------------------------------------------------------------


def session(student: str = STUDENT, role: str = wb.ROLE_STUDENT, **kwargs):
    return wb.create_session(
        student_id=student,
        role=role,
        qrcode=kwargs.pop("qrcode", "qr-1"),
        qr_url="https://liteapp.weixin.qq.com/q/qr-1",
        base_url="https://ilinkai.weixin.qq.com/",
        **kwargs,
    )


def test_a_session_belongs_to_one_student_and_only_the_latest_is_kept():
    first = session(now=100.0)
    assert first.pair_code and len(first.pair_code) == 4
    assert wb.get_session(first.id, STUDENT) is not None
    assert wb.get_session(first.id, OTHER) is None
    assert wb.get_session("not-an-id", STUDENT) is None
    second = session(qrcode="qr-2", now=101.0)
    assert wb.get_session(first.id, STUDENT) is None
    assert wb.get_session(second.id, STUDENT) is not None
    other_role = session(role=wb.ROLE_PARENT, label="妈妈", now=102.0)
    assert other_role.pair_code == "" and other_role.label == "妈妈"
    assert wb.get_session(second.id, STUDENT) is not None  # 不同角色互不影响


def test_expired_sessions_are_dropped_when_a_new_one_is_made():
    old = session(student=OTHER, now=100.0)
    session(now=100.0 + wb.SESSION_TTL_S + 5)
    assert wb.get_session(old.id, OTHER) is None


def test_session_updates_and_deletion():
    made = session()
    updated = wb.update_session(made.id, verify_code="123456", base_url="https://hz.weixin.qq.com/")
    assert updated is not None
    assert (updated.verify_code, updated.base_url) == ("123456", "https://hz.weixin.qq.com/")
    with pytest.raises(ValueError):
        wb.update_session(made.id, qrcode="swapped")
    assert wb.delete_session(made.id) is True
    assert wb.delete_session(made.id) is False
    assert wb.update_session(made.id, status="x") is None
    assert "qr-1" not in repr(made)  # 二维码令牌不进日志


# ---------------------------------------------------------------------------
# 运行状态、删除、损坏
# ---------------------------------------------------------------------------


def test_runtime_state_round_trip_and_trimming():
    bot = make()
    assert wb.load_runtime_state(bot.id) == {"cursor": "", "contexts": {}, "seen": [], "extra": {}}
    seen = [f"m{i}" for i in range(wb.SEEN_LIMIT + 50)]
    wb.save_runtime_state(
        bot.id,
        {
            "cursor": "42",
            "contexts": {"wx-1": {"token": "c", "at": 1.0}},
            "seen": seen,
            "extra": {"session": {"id": "s1", "at": 5.0}},
        },
    )
    state = wb.load_runtime_state(bot.id)
    assert state["cursor"] == "42" and state["contexts"]["wx-1"]["token"] == "c"
    assert state["seen"] == seen[-wb.SEEN_LIMIT :]
    assert state["extra"] == {"session": {"id": "s1", "at": 5.0}}
    wb.delete_runtime_state(bot.id)
    assert wb.load_runtime_state(bot.id)["cursor"] == ""
    wb.save_runtime_state("../../etc/passwd", {"cursor": "x"})  # 不是机器人 id：不写任何东西
    assert not list(wb.wechat_root().rglob("passwd*"))


def test_state_of_a_bot_that_is_gone_is_not_written_and_orphans_are_swept():
    bot = make()
    wb.save_runtime_state(bot.id, {"cursor": "1"})
    wb.remove_bot(bot.id)
    wb.save_runtime_state(bot.id, {"cursor": "2"})  # 机器人已经没了：不留没人认领的文件
    assert not (wb.wechat_root() / "state" / f"{bot.id}.json").exists()

    keep = make(owner="wx-keep")
    wb.save_runtime_state(keep.id, {"cursor": "3"})
    stray = wb.wechat_root() / "state" / f"wb_{'a' * 32}.json"
    stray.write_text('{"cursor": "x"}', encoding="utf-8")
    other = wb.wechat_root() / "state" / "notes.json"  # 不是机器人 id 的文件不碰
    other.write_text("{}", encoding="utf-8")
    assert wb.prune_orphan_state() == 1
    assert not stray.exists() and other.exists()
    assert wb.load_runtime_state(keep.id)["cursor"] == "3"


def test_a_damaged_runtime_state_only_costs_a_refetch():
    bot = make()
    wb.save_runtime_state(bot.id, {"cursor": "7"})
    (wb.wechat_root() / "state" / f"{bot.id}.json").write_text("{not json", encoding="utf-8")
    assert wb.load_runtime_state(bot.id) == {"cursor": "", "contexts": {}, "seen": [], "extra": {}}


def test_a_damaged_bots_file_is_an_error_not_an_empty_list():
    make()
    (wb.wechat_root() / "bots.json").write_text("{broken", encoding="utf-8")
    with pytest.raises(wb.BindingStorageError):
        wb.list_bots()
    with pytest.raises(wb.BindingStorageError):
        wb.is_enabled()
    for damaged in (b"[1, 2]", b"\xff\xfe\x00{"):
        (wb.wechat_root() / "bots.json").write_bytes(damaged)
        with pytest.raises(wb.BindingStorageError):
            wb.list_bots()


def test_removing_a_student_removes_everything_of_theirs():
    mine = make(owner="wx-1")
    parent = make(role=wb.ROLE_PARENT, owner="wx-2")
    theirs = make(student=OTHER, owner="wx-3")
    made = session()
    other_session = session(student=OTHER, qrcode="qr-o")
    for bot in (mine, parent, theirs):
        wb.save_runtime_state(bot.id, {"cursor": "1"})
    assert wb.remove_student(STUDENT) == 2
    assert [b.id for b in wb.list_bots()] == [theirs.id]
    assert wb.get_session(made.id, STUDENT) is None
    assert wb.get_session(other_session.id, OTHER) is not None
    assert (
        wb.load_runtime_state(mine.id)["cursor"] == ""
        and wb.load_runtime_state(theirs.id)["cursor"] == "1"
    )
    assert not (wb.wechat_root() / "state" / f"{parent.id}.json").exists()
    assert wb.remove_student(STUDENT) == 0


def test_remove_bot_deletes_its_token_from_disk():
    bot = make(token="disk-visible-token")
    assert "disk-visible-token" in (wb.wechat_root() / "bots.json").read_text(encoding="utf-8")
    assert wb.remove_bot(bot.id) is True
    assert wb.remove_bot(bot.id) is False
    assert "disk-visible-token" not in (wb.wechat_root() / "bots.json").read_text(encoding="utf-8")


# ---------------------------------------------------------------------------
# 站点地址（发给家长的网页链接用）
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("said", "kept"),
    [
        ("", ""),
        ("   ", ""),
        ("https://study.example.com", "https://study.example.com"),
        ("https://study.example.com/", "https://study.example.com"),
        (" HTTP://Study.Example.COM:3782// ", "http://study.example.com:3782"),
        ("http://[::1]:3782", "http://[::1]:3782"),
    ],
)
def test_the_site_address_is_kept_in_one_plain_form(said, kept):
    assert wb.normalize_public_url(said) == kept


def test_the_site_address_survives_the_other_writes_to_the_same_file(mu_isolated_root):
    wb.set_public_url("https://study.example.com")
    wb.set_enabled(True)
    assert wb.get_public_url() == "https://study.example.com"
    wb.set_public_url("")
    assert wb.is_enabled() is True and wb.get_public_url() == ""


def test_a_damaged_site_address_in_the_file_reads_as_not_set(mu_isolated_root):
    wb.set_enabled(True)
    path = wb.wechat_root() / "bots.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["public_url"] = "https://evil.example.com/steal?x="
    path.write_text(json.dumps(data), encoding="utf-8")
    assert wb.get_public_url() == ""
    assert wb.effective_public_url() == ("", "")
