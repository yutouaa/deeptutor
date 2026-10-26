"""账本的访问路径：读不抢写锁、实例复用、按回合查找走索引、旧库自动迁移。"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from uuid import uuid4

from deeptutor.services.plans.access import BillingIdentity
from deeptutor.services.plans.store import PlanStore, get_plan_store


def test_read_only_snapshots_do_not_queue_behind_a_writer(tmp_path):
    store = PlanStore(tmp_path / "plans.sqlite3")
    writer = sqlite3.connect(store.path, isolation_level=None)
    writer.execute("BEGIN IMMEDIATE")
    elapsed: dict[str, float] = {}

    def read() -> None:
        started = time.perf_counter()
        store.snapshot("student")
        store.templates()
        store.pricing_state()
        elapsed["read"] = time.perf_counter() - started

    thread = threading.Thread(target=read)
    thread.start()
    thread.join(timeout=5)
    writer.execute("COMMIT")
    writer.close()
    assert not thread.is_alive(), "只读查询不应等待写事务"
    assert elapsed["read"] < 1.0


def test_get_plan_store_reuses_the_instance_and_rebuilds_a_deleted_ledger(tmp_path, monkeypatch):
    from deeptutor.multi_user import paths

    monkeypatch.setattr(paths, "SYSTEM_ROOT", tmp_path / "system")
    first = get_plan_store()
    assert get_plan_store() is first
    first.path.unlink()
    rebuilt = get_plan_store()
    assert rebuilt is not first
    assert rebuilt.snapshot("student")["status"] == "none"


def test_executions_are_found_by_turn_through_an_index(tmp_path):
    store = PlanStore(tmp_path / "plans.sqlite3")
    with store._transaction(write=False) as db:
        plan = " ".join(
            str(row["detail"])
            for row in db.execute(
                "EXPLAIN QUERY PLAN SELECT * FROM executions WHERE turn_id=?", ("t",)
            )
        )
    assert "execution_turns" in plan


def test_a_legacy_ledger_without_the_turn_column_is_migrated_and_backfilled(tmp_path):
    path = tmp_path / "legacy.sqlite3"
    legacy = sqlite3.connect(path)
    legacy.execute(
        "CREATE TABLE executions (operation_id TEXT PRIMARY KEY, account_id TEXT NOT NULL,"
        " digest TEXT NOT NULL, body TEXT NOT NULL)"
    )
    legacy.execute(
        "INSERT INTO executions VALUES (?,?,?,?)",
        ("op-old", "student", "d", json.dumps({"turn_id": "turn-old", "execution_id": "e"})),
    )
    legacy.commit()
    legacy.close()

    store = PlanStore(path)
    with store._transaction(write=False) as db:
        row = db.execute("SELECT turn_id FROM executions WHERE operation_id='op-old'").fetchone()
    assert row["turn_id"] == "turn-old"


def test_reconciling_a_lost_turn_only_touches_that_turns_executions(tmp_path):
    store = PlanStore(tmp_path / "plans.sqlite3")
    mine = BillingIdentity("student", "op-mine", uuid4().hex, "turn")
    other = BillingIdentity("student", "op-other", uuid4().hex, "turn")
    for identity, turn in ((mine, "turn-1"), (other, "turn-2")):
        store.begin_execution(identity, {"content": identity.operation_id})
        store.bind_execution(identity, "session", turn)

    store.reconcile_lost_turn("turn-1")

    assert store.get_execution("op-mine", "student")["state"] == "failed"
    assert store.get_execution("op-other", "student")["state"] == "running"
