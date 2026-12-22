"""``PlanStore.turn_history``：只给出一个账号提过几个问题、什么时候提的，不带任何内容。

家长的微信使用情况报告靠它。只数「用户自己发起的提问」：重新生成、后台辅助调用、别人的账号都不算。
"""

from __future__ import annotations

from uuid import uuid4

import pytest

from deeptutor.services.plans.access import BillingIdentity
from deeptutor.services.plans.store import PlanStore


class Clock:
    def __init__(self, now: float = 1_800_000_000.0) -> None:
        self.now = now

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def store(tmp_path, clock):
    return PlanStore(tmp_path / "plans.sqlite3", clock=clock)


def _identity(account="student", *, operation_id=None, source="turn", parent=None):
    return BillingIdentity(
        account,
        operation_id or uuid4().hex,
        uuid4().hex,
        source,
        False,
        parent,
    )


def test_a_new_account_has_no_history(store):
    assert store.turn_history("student") == []


def test_each_question_is_listed_with_its_start_time_and_state(store, clock):
    first = _identity()
    store.begin_execution(first, {"content": "private question one"})
    store.finish_execution(first)
    clock.now += 3600
    second = _identity()
    store.begin_execution(second, {"content": "private question two"})

    history = store.turn_history("student")

    assert [item["state"] for item in history] == ["settled", "running"]
    assert history[0]["started_at"] < history[1]["started_at"]
    assert all(set(item) == {"started_at", "state", "mode", "outcome"} for item in history)


def test_the_mode_and_the_outcome_come_along_so_a_parent_can_be_told_how_many_full_solutions(store):
    solved = _identity()
    store.begin_execution(solved, {"content": "private", "capability": "deep_solve"})
    store.update_execution(solved, result={"turn_id": "t1", "status": "completed"})
    store.finish_execution(solved)
    broken = _identity()
    store.begin_execution(broken, {"content": "private", "capability": "deep_solve"})
    store.update_execution(broken, result={"turn_id": "t2", "status": "failed"})
    # 答失败的回合照样走正常结算，所以光看 state 分不出来。
    store.finish_execution(broken)
    chat = _identity()
    store.begin_execution(chat, {"content": "private", "capability": None})

    history = store.turn_history("student")

    assert [(item["mode"], item["state"], item["outcome"]) for item in history] == [
        ("deep_solve", "settled", "completed"),
        ("deep_solve", "settled", "failed"),
        ("", "running", ""),
    ]
    assert "private" not in repr(history)


def test_recording_the_mode_does_not_change_what_counts_as_the_same_request(store):
    """同一个操作号重发，靠请求摘要认；多记的模式名不能让它变成另一个请求。"""
    identity = _identity()
    payload = {"content": "hi", "capability": "deep_solve"}
    assert store.begin_execution(identity, payload)["created"] is True
    assert store.begin_execution(identity, dict(payload))["created"] is False


def test_nothing_of_the_question_itself_comes_back(store):
    store.begin_execution(_identity(), {"content": "the student's private question"})
    assert "private" not in repr(store.turn_history("student"))


def test_only_the_asked_account_is_listed(store):
    store.begin_execution(_identity("student"), {"content": "mine"})
    store.begin_execution(_identity("someone-else"), {"content": "theirs"})
    store.begin_execution(_identity("someone-else"), {"content": "theirs too"})

    assert len(store.turn_history("student")) == 1
    assert len(store.turn_history("someone-else")) == 2


def test_work_derived_from_a_question_is_not_another_question(store):
    question = _identity()
    store.begin_execution(question, {"content": "hi"})
    # 一个回合里派生出的后台调用：同一个付费人，带着父操作号
    store.begin_execution(
        _identity(source="turn", parent=question.operation_id), {"content": "helper"}
    )

    assert len(store.turn_history("student")) == 1


def test_other_kinds_of_execution_are_not_questions(store):
    for source in ("regenerate", "suggestions", "memory", "partner"):
        store.begin_execution(_identity(source=source), {"content": source})

    assert store.turn_history("student") == []


def test_an_execution_that_was_never_started_leaves_no_trace(store):
    identity = _identity()
    store.begin_execution(identity, {"content": "hi"})
    assert store.discard_unstarted_execution(identity) is True

    assert store.turn_history("student") == []
