"""「学生体验」：等了多久、有没有没答成的。只看账本和调用记录里的时间，不碰提问内容。"""

from __future__ import annotations

import json
from types import SimpleNamespace as NS
from uuid import uuid4

import pytest

from deeptutor.services import student_experience as experience
from deeptutor.services.llm.usage_ledger import record_call
from deeptutor.services.plans import store as store_module
from deeptutor.services.plans.access import BillingIdentity
from deeptutor.services.plans.store import PlanStore

NOW = 1_800_000_000.0


@pytest.fixture
def world(tmp_path, monkeypatch):
    clock = [NOW - 3600]
    store = PlanStore(tmp_path / "plans.sqlite3", clock=lambda: clock[0])
    accounts = [
        {"id": name, "username": name, "preset": "student", "disabled": False}
        for name in ("calm", "unlucky", "silent")
    ]
    accounts.append({"id": "boss", "username": "boss", "preset": "standard"})
    monkeypatch.setattr(store_module, "get_plan_store", lambda: store)
    monkeypatch.setattr("deeptutor.multi_user.identity.list_user_info", lambda: accounts)
    monkeypatch.setattr(experience, "_usage_db", lambda account: tmp_path / account / "u.sqlite3")

    def call(account, *, turn="", at=None, source="", **usage):
        record_call(
            tmp_path / account / "u.sqlite3",
            {"call_id": uuid4().hex, **usage},
            started_at=clock[0] if at is None else at,
            turn_id=turn,
            source=source,
        )

    def ask(account, *, wait=None, total=10.0, status="completed", relays=("a",), ago=3600.0):
        """一次提问：``wait`` 秒后出第一个字，``total`` 秒后结束。"""
        clock[0] = asked = NOW - ago
        identity = BillingIdentity(account, uuid4().hex, uuid4().hex, "turn")
        turn = f"turn-{uuid4().hex}"
        store.begin_execution(identity, {"content": "private question", "capability": "chat"})
        store.update_execution(identity, turn_id=turn)
        if status is None:
            return turn
        with store._transaction() as db:
            for relay in relays:
                body = {"rate": {"profile_id": relay}, "status": "settled"}
                db.execute(
                    "INSERT INTO attempts VALUES (?,?,?,?)",
                    (uuid4().hex, account, identity.operation_id, json.dumps(body)),
                )
        call(account, turn=turn, at=asked, ttft_seconds=wait)
        store.update_execution(identity, result={"turn_id": turn, "status": status})
        clock[0] = asked + total
        store.finish_execution(identity)
        return turn

    def report(days=7):
        built = experience.build_experience_report(days, now=NOW)
        return built, {student.username: student for student in built.students}

    return NS(ask=ask, call=call, report=report, tmp_path=tmp_path)


def test_each_student_gets_the_usual_and_the_longest_wait(world):
    for wait in (1.0, 2.0, 30.0):
        world.ask("calm", wait=wait, total=40)
    built, students = world.report()
    calm = students["calm"]
    assert (calm.questions, calm.failed, calm.slow) == (3, 0, 1)
    assert calm.typical_wait_seconds == pytest.approx(2.0)
    assert calm.slowest_wait_seconds == pytest.approx(30.0)
    assert [q.wait_seconds for q in calm.troubles] == [pytest.approx(30.0)]
    assert students["silent"].questions == 0 and students["silent"].typical_wait_seconds is None
    assert "boss" not in students  # 只列学生
    assert built.total.questions == 3 and "private" not in built.model_dump_json()


def test_retries_inside_one_question_count_as_waiting(world):
    """第一次调用没出字、重试才答上：等的时间从提问算起，不是从重试算起。"""
    turn = world.ask("calm", wait=None, total=60, ago=3600)
    world.call("calm", turn=turn, at=NOW - 3600 + 25, ttft_seconds=2.0)
    _, students = world.report()
    assert students["calm"].typical_wait_seconds == pytest.approx(27.0)


def test_failed_questions_come_first_and_say_what_happened(world):
    world.ask("calm", wait=1.0)
    world.ask("unlucky", status="failed", total=93, relays=("a", "b"), ago=600)
    world.ask("unlucky", status="failed", total=0, relays=(), ago=300)
    built, students = world.report()
    assert built.students[0].username == "unlucky" and students["unlucky"].failed == 2
    refused, broken = students["unlucky"].troubles  # 最近的在前
    assert (refused.relays, broken.relays) == (0, 2)
    assert broken.wait_seconds is None and broken.total_seconds == pytest.approx(93.0)
    assert built.total.failed == 2 and built.total.switched == 1


def test_giving_up_after_a_long_silence_is_slow_but_a_quick_stop_is_not(world):
    world.ask("calm", status="cancelled", total=45)
    world.ask("calm", status="cancelled", total=3)
    _, students = world.report()
    assert (students["calm"].stopped, students["calm"].slow) == (2, 1)
    assert students["calm"].failed == 0


def test_a_question_still_being_answered_is_not_a_failure(world):
    world.ask("calm", status=None)
    _, students = world.report()
    assert (students["calm"].questions, students["calm"].failed) == (1, 0)
    assert students["calm"].troubles == []


def test_only_the_asked_period_counts(world):
    world.ask("calm", wait=1.0, ago=3 * 86400)
    world.ask("calm", wait=1.0, ago=60)
    assert world.report(days=1)[1]["calm"].questions == 1
    assert world.report(days=7)[1]["calm"].questions == 2


def test_cache_hits_are_weighed_by_tokens_and_unknown_stays_unknown(world):
    world.call("calm", prompt_tokens=3000, cache_read_input_tokens=2700)
    world.call("calm", prompt_tokens=1000, cache_read_input_tokens=0)
    world.call("calm", prompt_tokens=9000)  # 没报缓存的那次不拉低比例
    world.call("unlucky", prompt_tokens=5000)
    # 后台整理学习笔记每次都是新内容，不是学生的提问，不算进来。
    world.call("calm", source="student_memory", prompt_tokens=8000, cache_read_input_tokens=0)
    built, students = world.report()
    assert students["calm"].cache_hit_rate == pytest.approx(0.675)
    assert students["unlucky"].cache_hit_rate is None
    assert built.total.cache_hit_rate == pytest.approx(0.675)


def test_a_broken_usage_file_is_said_out_loud_instead_of_showing_zero(world):
    world.ask("calm", wait=1.0)
    (world.tmp_path / "calm" / "u.sqlite3").write_bytes(b"not a database" * 100)
    for leftover in (world.tmp_path / "calm").glob("u.sqlite3-*"):
        leftover.unlink()
    _, students = world.report()
    assert students["calm"].unreadable and students["calm"].typical_wait_seconds is None
    assert students["calm"].questions == 1
