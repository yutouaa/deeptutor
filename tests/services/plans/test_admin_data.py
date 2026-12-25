"""后台「数据总览」和学生汇总：真的账本、真的账号字段，按北京时间分天，不出网。"""

from __future__ import annotations

from datetime import datetime, timedelta
from io import BytesIO
from types import SimpleNamespace as NS
from uuid import NAMESPACE_DNS, uuid4, uuid5

from openpyxl import load_workbook
import pytest

from deeptutor.services import admin_data, admin_data_export, student_experience
from deeptutor.services.plans import store as store_module
from deeptutor.services.plans.access import BillingIdentity
from deeptutor.services.wechat.messages import LOCAL_TZ
from tests.services.plans.conftest import meter_usage

#: 北京时间 2027 年 1 月 15 日（周五）16:00。
NOW = datetime(2027, 1, 15, 16, tzinfo=LOCAL_TZ)


def uid(name: str) -> str:
    """服务器生成的那种账号编号。"""
    return f"u_{uuid5(NAMESPACE_DNS, name).hex}"


def ago(**delta) -> datetime:
    return NOW - timedelta(**delta)


@pytest.fixture
def world(plan_store, template, clock, tmp_path, monkeypatch):
    clock[0] = ago(days=40).timestamp()
    plan = template(total="1000", weekly="1000", duration=90)
    users: list[dict] = []

    def join(name, joined, **extra):
        users.append(
            {
                "id": uid(name),
                "username": name,
                "role": "user",
                "preset": "student",
                "created_at": joined.isoformat() if joined else "",
                "disabled": False,
                "must_change_password": False,
                "grade": None,
                **extra,
            }
        )
        if extra.get("role") == "admin":
            return
        plan_store.apply_action(
            "admin",
            {
                "operation_id": f"open-{uid(name)}",
                "action": "activate",
                "account_id": uid(name),
                "template_id": plan["template_id"],
                "version": plan["version"],
                "source_note": "fixture",
                "period_id": None,
                "expected_revision": None,
            },
        )

    def ask(name, at, *, mode="chat", status="completed", is_admin=False):
        """一次提问（不含调用）。"""
        clock[0] = at.timestamp()
        payer = BillingIdentity(uid(name), uuid4().hex, uuid4().hex, "turn", is_admin)
        plan_store.begin_execution(payer, {"content": "绝不能出现的题目", "capability": mode})
        plan_store.update_execution(payer, turn_id=uuid4().hex, result={"status": status})
        plan_store.finish_execution(payer)

    def call(name, at, end="settle", **usage):
        """一次模型调用；``end`` 是它的结局。"""
        clock[0] = at.timestamp()
        payer = BillingIdentity(uid(name), uuid4().hex, uuid4().hex, "suggestions")
        made = plan_store.reserve_attempt(payer, "p", "m", 50_000_000, "openai_text_v1")
        key = made["attempt_id"], made["fence"]
        plan_store.mark_sent(*key)
        proof = {"reliable": True, "x": 1}
        if end == "settle":
            plan_store.settle(*key, meter_usage(**usage), proof)
        elif end == "refused":
            plan_store.release_rejected(*key, 503)
        elif end == "pending":
            plan_store.pending(*key, "stream_interrupted")
        elif end == "waived":
            plan_store.waive_attempt(*key)
            if usage:
                plan_store.settle(*key, meter_usage(**usage), proof)
        else:
            assert end == "running"
        return made

    monkeypatch.setattr(store_module, "get_plan_store", lambda: plan_store)
    monkeypatch.setattr("deeptutor.multi_user.identity.list_user_info", lambda: list(users))
    monkeypatch.setattr(student_experience, "_usage_db", lambda name: tmp_path / name / "u.sqlite3")
    monkeypatch.setattr(
        "deeptutor.services.study_summary._student_chat_db", lambda name: tmp_path / name / "c.db"
    )
    monkeypatch.setattr("deeptutor.multi_user.parent_links.links_dir", lambda: tmp_path / "links")
    monkeypatch.setattr("deeptutor.multi_user.wechat_bindings.list_bots", lambda **_: [])

    def overview(days=7):
        clock[0] = NOW.timestamp()
        return admin_data.build_data_overview(days, NOW.timestamp())

    def student(name, days=7):
        clock[0] = NOW.timestamp()
        return admin_data.build_student_data(uid(name), days, NOW.timestamp())

    def workbook(days=7):
        clock[0] = NOW.timestamp()
        name, content = admin_data_export.build_data_workbook(days, NOW.timestamp())
        book = load_workbook(BytesIO(content))
        return name, {
            page.title: [[cell.value for cell in row] for row in page.iter_rows()] for page in book
        }

    return NS(
        join=join,
        ask=ask,
        call=call,
        overview=overview,
        student=student,
        workbook=workbook,
        users=users,
        store=plan_store,
    )


def test_days_follow_beijing_time_and_every_day_is_listed(world):
    world.join("ming", ago(days=30))
    # 北京时间 14 日 23:59 和 15 日 00:01；按 UTC 算是同一天。
    world.ask("ming", NOW.replace(day=14, hour=23, minute=59))
    world.ask("ming", NOW.replace(hour=0, minute=1))
    seen = world.overview()
    assert [day.date for day in seen.daily] == [f"2027-01-{n:02d}" for n in range(9, 16)]
    assert [day.questions for day in seen.daily] == [0, 0, 0, 0, 0, 1, 1]
    assert (seen.start_date, seen.end_date) == ("2027-01-09", "2027-01-15")


def test_an_active_student_counts_once_however_often_they_ask(world):
    for name in ("ming", "hong", "gang"):
        world.join(name, ago(days=30))
    for day in (0, 1, 1):
        world.ask("ming", ago(days=day))
    world.ask("hong", ago(days=1))
    seen = world.overview()
    assert (seen.total.questions, seen.total.active_students) == (4, 2)
    assert [day.active_students for day in seen.daily][-2:] == [2, 1]
    rows = {row.username: row for row in seen.rows}
    assert [row.username for row in seen.rows][0] == "ming"  # 提问多的在前
    assert (rows["ming"].questions, rows["ming"].active_days) == (3, 2)
    assert rows["gang"].questions == 0 and rows["gang"].last_asked_at is None


def test_the_previous_period_stops_at_the_same_time_of_day(world):
    """今天才到 16 点：上一期最后一天也只算到 16 点，不拿半天比一整天。"""
    world.join("ming", ago(days=30))
    world.join("hong", ago(days=7, hours=1))
    world.join("gang", ago(days=6))
    world.ask("ming", ago(days=7, hours=1))  # 上一期最后一天 15 点：算
    world.ask("ming", ago(days=7) + timedelta(hours=1))  # 同一天 17 点：两期都不算
    world.ask("ming", ago(days=14))  # 上一期之前
    seen = world.overview()
    assert (seen.total.questions, seen.previous.questions) == (0, 1)
    assert (seen.total.new_students, seen.previous.new_students) == (1, 1)
    # 「多久没来」看的是最近一次提问，不受时间段限制。
    ming = next(row for row in seen.rows if row.username == "ming")
    assert ming.last_asked_at.startswith("2027-01-08T09:00")


def test_tokens_and_cost_come_from_the_settled_usage(world):
    world.join("ming", ago(days=30))
    # 每百万 token 输入 1 元、输出 1 元；命中缓存的不要钱（fixture 价格是 0）。
    world.call("ming", ago(hours=1), input=1_000_000, cache_read=500_000, output=200_000)
    world.call("ming", ago(hours=2), "waived", input=300_000)  # 换家放弃：花了钱，不收点数
    total = world.overview().total
    assert (total.calls, total.input_tokens, total.cached_tokens) == (2, 1_800_000, 500_000)
    assert total.output_tokens == 200_000 and total.tokens_unknown == 0
    assert total.cost_cny == "1.500000" and total.cost_unknown == 0
    assert total.consumed_units == "1200000"
    assert total.questions == 0  # 自动发的调用不算提问


def test_unknown_usage_is_counted_apart_and_never_shown_as_zero(world):
    world.join("ming", ago(days=30))
    world.join("hong", ago(days=30))
    world.call("ming", ago(hours=1), input=1_000_000)
    world.call("ming", ago(hours=2), "pending")
    world.call("ming", ago(hours=3), "waived")
    world.call("ming", ago(hours=4), "refused")  # 对方明确拒绝：没花钱，不是未知
    world.call("ming", ago(hours=5), "running")  # 还没结束：不算未知
    world.call("hong", ago(hours=6), "pending")
    seen = world.overview()
    rows = {row.username: row for row in seen.rows}
    assert (rows["ming"].cost_cny, rows["ming"].cost_unknown) == ("1.000000", 2)
    assert rows["ming"].tokens_unknown == 2 and rows["ming"].calls == 5
    assert (rows["hong"].cost_cny, rows["hong"].cost_unknown) == (None, 1)
    # Token 也一样：一次都没读到就是不知道，不写 0。
    assert (rows["hong"].input_tokens, rows["hong"].output_tokens) == (None, None)
    assert rows["hong"].tokens_unknown == 1
    assert seen.total.input_tokens == 1_000_000
    student = dict(zip(world.workbook()[1]["学生"][0], world.workbook()[1]["学生"][2], strict=True))
    assert (student["输入 Token"], student["费用（元）"]) == ("未知", "未知")
    assert (seen.total.cost_cny, seen.total.cost_unknown) == ("1.000000", 3)


@pytest.mark.parametrize(("action", "points"), [("release", 0), ("charge_upper_bound", 50_000_000)])
def test_settling_a_pending_call_by_hand_does_not_make_its_cost_known(world, action, points):
    """手工处理只决定收学生多少点；中转站收了多少，仍然没人知道。"""
    world.join("ming", ago(days=30))
    made = world.call("ming", ago(hours=1), "pending")
    world.store.resolve_pending(made["attempt_id"], "admin", action, "已核对")
    total = world.overview().total
    assert total.consumed_units == str(points)
    assert (total.cost_cny, total.cost_unknown, total.tokens_unknown) == (None, 1, 1)
    assert world.workbook()[1]["每次调用"][1][-1] == "未知"


def test_the_administrator_is_nobodys_student(world):
    world.join("boss", ago(days=1), role="admin", preset="standard")
    world.ask("boss", ago(hours=1), is_admin=True)
    seen = world.overview()
    assert (seen.students, seen.total.questions, seen.total.new_students) == (0, 0, 0)
    assert seen.rows == [] and seen.removed is None
    assert world.student("boss") is None and world.student("nobody") is None


def test_deleted_accounts_keep_counting_as_one_line(world):
    for name in ("ming", "left", "gone"):
        world.join(name, ago(days=3))
        world.ask(name, ago(days=1))
        world.call(name, ago(days=1), input=1_000_000)
    world.users[:] = world.users[:1]
    seen = world.overview()
    assert seen.total.questions == 3 and seen.total.cost_cny == "3.000000"
    assert [row.username for row in seen.rows] == ["ming"]
    assert seen.removed.questions == 2 and seen.removed.cost_cny == "2.000000"
    assert seen.total.new_students == 1  # 注册时间跟着账号一起没了


def test_models_and_relays_go_by_the_names_the_administrator_gave(world, monkeypatch):
    option = {
        "profile_id": "p",
        "model_id": "m",
        "model_name": "小鲸鱼",
        "profile_name": "公司中转",
    }
    monkeypatch.setattr(
        "deeptutor.services.model_selection.list_llm_options", lambda _: {"options": [option]}
    )
    world.join("ming", ago(days=30))
    world.call("ming", ago(hours=1), input=1_000_000)
    seen = world.overview()
    assert [(share.label, share.cost_cny) for share in seen.models] == [("小鲸鱼", "1.000000")]
    assert [(share.key, share.label) for share in seen.relays] == [("p", "公司中转")]


def test_one_student_gets_only_their_own_numbers(world):
    world.join("ming", ago(days=30), grade=8, must_change_password=True)
    world.join("hong", ago(days=30))
    world.ask("ming", ago(days=1), mode="deep_solve")
    world.ask("ming", ago(hours=2), status="failed")
    world.ask("hong", ago(hours=1), mode="deep_question")
    world.call("ming", ago(hours=1), input=1_000_000)
    world.call("hong", ago(hours=1), input=5_000_000)
    seen = world.student("ming")
    assert (seen.student.questions, seen.student.failed, seen.student.active_days) == (2, 1, 2)
    assert seen.student.cost_cny == "1.000000" and seen.student.grade == 8
    assert {count.mode: count.questions for count in seen.modes} == {
        "chat": 1,
        "deep_solve": 1,
        "deep_question": 0,
    }
    assert seen.must_change_password and seen.plan.status == "active"
    assert (seen.experience.questions, seen.experience.failed) == (2, 1)
    assert (seen.study.answered, seen.study.full_solutions) == (0, 1)
    assert seen.parent_link is False
    assert (seen.wechat.student, seen.wechat.parents) == (None, 0)
    assert "绝不能出现的题目" not in seen.model_dump_json() + world.overview().model_dump_json()


def test_the_workbook_repeats_the_page_and_lists_every_call(world):
    world.join("ming", ago(days=2), grade=8)
    world.ask("ming", ago(days=1))
    world.call("ming", ago(days=1), input=1_000_000, output=500_000)
    world.call("ming", ago(hours=1), "pending")
    name, pages = world.workbook()
    assert name == "deeptutor-2027-01-09-2027-01-15.xlsx"
    assert list(pages) == ["说明", "每天", "学生", "模型和中转站", "每次调用"]
    assert len(pages["每天"]) == 1 + 7 and pages["每天"][0][0] == "日期"
    student = dict(zip(*pages["学生"], strict=True))
    assert (student["用户名"], student["年级"], student["提问次数"]) == ("ming", "初二", 1)
    assert (student["费用（元）"], student["费用未知的次数"]) == (1.5, 1)
    head, held, settled = pages["每次调用"]
    assert dict(zip(head, held, strict=True))["费用（元）"] == "未知"  # 最近的在前
    row = dict(zip(head, settled, strict=True))
    assert (row["时间"], row["输入 Token"], row["费用（元）"]) == (
        "2027-01-14 16:00:00",
        1_000_000,
        1.5,
    )
    assert "绝不能出现的题目" not in str(pages)


def test_a_username_that_looks_like_a_formula_stays_text(world):
    world.join('=HYPERLINK("https://x.invalid")', ago(days=2))
    _, content = admin_data_export.build_data_workbook(7, NOW.timestamp())
    page = load_workbook(BytesIO(content))["学生"]
    assert page["A2"].data_type == "s" and page["A2"].value.startswith("=HYPERLINK")


def test_a_cut_call_list_says_so(world, monkeypatch):
    monkeypatch.setattr(admin_data_export, "MAX_CALL_ROWS", 2)
    world.join("ming", ago(days=2))
    for hours in (1, 2, 3):
        world.call("ming", ago(hours=hours), input=hours)
    _, pages = world.workbook()
    assert [row[5] for row in pages["每次调用"][1:]] == [1, 2]
    assert "共 3 次，表里只列最近 2 次" in str(pages["说明"])


def test_the_listed_calls_are_the_ones_in_the_totals(world):
    """导出到一半又有学生在问：明细和合计还是同一批调用。"""
    world.join("ming", ago(days=2))
    world.call("ming", ago(hours=1), input=1)
    world.call("ming", ago(hours=-1), input=2)
    _, pages = world.workbook()
    assert dict(zip(*pages["学生"], strict=True))["调用次数"] == len(pages["每次调用"]) - 1 == 1


def test_what_left_the_catalog_keeps_a_readable_name(world, monkeypatch):
    """模型删了用对方的模型名；中转站还在、只是下面没有模型了，仍然叫管理员起的名字。"""
    catalog = {"services": {"llm": {"profiles": [{"id": "p", "name": "公司中转", "models": []}]}}}
    world.join("ming", ago(days=30))
    world.call("ming", ago(hours=1), input=1)
    monkeypatch.setattr("deeptutor.multi_user.model_access.admin_catalog", lambda: catalog)
    seen = world.overview()
    assert [share.label for share in seen.relays] == ["公司中转"]
    assert [share.label for share in seen.models] == ["gpt-4o-mini-2024-07-18"]


def test_the_usage_page_names_its_groups(world, monkeypatch):
    options = [
        {"profile_id": p, "model_id": m, "model_name": name, "profile_name": relay}
        for p, m, name, relay in (
            ("p", "m", "小鲸鱼", "公司中转"),
            ("q", "n", "小鲸鱼", "备用中转"),
            ("q", "k", "大鲸鱼", "备用中转"),
        )
    ]
    monkeypatch.setattr(
        "deeptutor.services.model_selection.list_llm_options", lambda _: {"options": options}
    )
    world.join("ming", ago(days=30))
    world.call("ming", ago(hours=1), input=1)
    for by, label in (("model", "小鲸鱼"), ("relay", "公司中转")):
        groups = world.store.usage_summary(None, None, by)["groups"]
        assert admin_data.group_labels(groups) == {groups[0]["key"]: label}
    rows = [
        {"key": m, "profile_id": p, "model_id": m} for p, m in (("p", "m"), ("q", "n"), ("q", "k"))
    ]
    assert admin_data.group_labels(rows) == {
        "m": "小鲸鱼（公司中转）",
        "n": "小鲸鱼（备用中转）",
        "k": "大鲸鱼",
    }


def test_calls_are_listed_under_the_names_in_the_catalog(world, monkeypatch):
    option = {
        "profile_id": "p",
        "model_id": "m",
        "model_name": "小鲸鱼",
        "profile_name": "公司中转",
    }
    monkeypatch.setattr(
        "deeptutor.services.model_selection.list_llm_options", lambda _: {"options": [option]}
    )
    calls = [
        {"profile_id": "p", "model_id": "m", "model_label": "deepseek-chat"},
        {"profile_id": "gone", "model_id": "x", "model_label": "deepseek-chat"},
    ]
    named = admin_data.with_names(calls)
    assert [(call["model_name"], call["relay_name"]) for call in named] == [
        ("小鲸鱼", "公司中转"),
        ("deepseek-chat", "gone"),
    ]
