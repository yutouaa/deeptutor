"""账本占位只在“没有回合、也没有任何 attempt”时才可丢弃，让同一操作 ID 重试。"""

from __future__ import annotations

import json
from uuid import uuid4

import pytest

from deeptutor.services.plans.access import BillingIdentity
from deeptutor.services.plans.store import PlanStore


@pytest.fixture
def store(tmp_path):
    return PlanStore(tmp_path / "plans.sqlite3")


def _identity(operation_id="op-1", account="student"):
    return BillingIdentity(account, operation_id, uuid4().hex, "turn")


def test_an_unstarted_execution_is_forgotten_and_the_id_can_be_admitted_again(store):
    first = _identity()
    assert store.begin_execution(first, {"content": "hi"})["created"] is True
    assert store.discard_unstarted_execution(first) is True
    second = _identity()
    assert store.begin_execution(second, {"content": "hi"})["created"] is True


def test_a_bound_execution_is_kept(store):
    identity = _identity()
    store.begin_execution(identity, {"content": "hi"})
    store.bind_execution(identity, "session-1", "turn-1")
    assert store.discard_unstarted_execution(identity) is False
    assert store.begin_execution(_identity(), {"content": "hi"})["created"] is False


def test_an_execution_with_any_attempt_is_kept(store):
    identity = _identity()
    store.begin_execution(identity, {"content": "hi"})
    with store._transaction() as db:
        db.execute(
            "INSERT INTO attempts VALUES (?,?,?,?)",
            (
                "attempt-1",
                identity.account_id,
                identity.operation_id,
                json.dumps({"status": "released"}),
            ),
        )
    assert store.discard_unstarted_execution(identity) is False


def test_another_execution_fence_cannot_discard_it(store):
    identity = _identity()
    store.begin_execution(identity, {"content": "hi"})
    assert store.discard_unstarted_execution(_identity()) is False
    assert store.discard_unstarted_execution(_identity(account="someone-else")) is False
