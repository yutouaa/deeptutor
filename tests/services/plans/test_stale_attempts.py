"""进程崩溃遗留的占用：超过半小时还停在「已预占 / 已发出」的，转成待核对，一分不扣、一分不还。"""

from __future__ import annotations

import json
import sqlite3

import pytest

from deeptutor.services.plans import store as plan_store_module
from deeptutor.services.plans.access import BillingIdentity
from deeptutor.services.plans.store import STALE_ATTEMPT_SECONDS
from tests.services.plans.conftest import meter_usage
from tests.services.plans.test_attempts import payer, reserve

HALF_HOUR_AND_A_BIT = STALE_ATTEMPT_SECONDS + 60


def audits(store) -> list[dict]:
    with sqlite3.connect(store.path) as db:
        return [json.loads(body) for (body,) in db.execute("SELECT body FROM reconciliation_audit")]


def dispatched(store, units=6, operation="turn"):
    attempt = reserve(store, units, operation)
    store.mark_sent(attempt["attempt_id"], attempt["fence"])
    return attempt


def test_a_stale_dispatch_becomes_pending_with_every_point_still_held(plan_store, opened, clock):
    attempt = dispatched(plan_store)
    before = plan_store.snapshot("student")
    clock[0] += HALF_HOUR_AND_A_BIT
    assert plan_store.sweep_stale_attempts() == 1
    after = plan_store.snapshot("student")
    # 点数一分不动：占用还是原来的数，只是现在算「待核对」。
    for pool in ("base", "week"):
        assert after[pool]["consumed_units"] == before[pool]["consumed_units"]
        assert after[pool]["reserved_units"] == before[pool]["reserved_units"] == "6"
    assert after["totals"]["held_units"] == "6" and after["totals"]["pending_units"] == "6"
    (row,) = plan_store.pending_attempts()
    assert row["attempt_id"] == attempt["attempt_id"] and row["reason"] == "stale_in_flight"
    (audit,) = audits(plan_store)
    assert audit["kind"] == "stale_attempt_pending" and audit["status_before"] == "dispatching"
    assert audit["actor"] == "system" and audit["held_units"] == 6


def test_a_stale_unsent_reservation_is_listed_too(plan_store, opened, clock):
    attempt = reserve(plan_store, 6)  # 预占了但进程没来得及发
    clock[0] += HALF_HOUR_AND_A_BIT
    assert plan_store.sweep_stale_attempts() == 1
    (row,) = plan_store.pending_attempts()
    assert row["attempt_id"] == attempt["attempt_id"]
    assert audits(plan_store)[0]["status_before"] == "reserved"


def test_recent_finished_and_maintenance_attempts_are_left_alone(plan_store, opened, clock):
    dispatched(plan_store, 2, "recent")
    settled = dispatched(plan_store, 2, "done")
    plan_store.settle(
        settled["attempt_id"],
        settled["fence"],
        meter_usage(input=1),
        {"reliable": True, "provider_request_id": "r"},
    )
    released = reserve(plan_store, 2, "unsent")
    plan_store.release_unsent(released["attempt_id"], released["fence"])
    plan_store.audit_admin_attempt(
        BillingIdentity("admin", "maintenance", "e", "fixture", True),
        attempt_id="maintenance-attempt",
        profile_id="p",
        model_id="m",
        meter_id="admin_unmetered",
        usage=None,
        error=None,
    )
    clock[0] += STALE_ATTEMPT_SECONDS - 60  # 还没到半小时
    assert plan_store.sweep_stale_attempts() == 0
    clock[0] += 120  # 到了：只有还没了结的那一条（recent）会被转
    assert plan_store.sweep_stale_attempts() == 1
    assert [r["operation_id"] for r in plan_store.pending_attempts()] == ["recent"]
    assert plan_store.sweep_stale_attempts() == 0  # 再扫一遍不会重复处理


def test_the_clock_starts_when_the_request_was_sent_not_when_points_were_reserved(
    plan_store, opened, clock
):
    attempt = reserve(plan_store, 6)
    clock[0] += HALF_HOUR_AND_A_BIT
    plan_store.mark_sent(attempt["attempt_id"], attempt["fence"])  # 刚刚才发出
    assert plan_store.sweep_stale_attempts() == 0


def test_late_usage_still_settles_a_swept_attempt_and_an_admin_can_release_it(
    plan_store, opened, clock
):
    late = dispatched(plan_store, 6, "late")
    gone = dispatched(plan_store, 2, "gone")
    clock[0] += HALF_HOUR_AND_A_BIT
    assert plan_store.sweep_stale_attempts() == 2
    # 其实没死、只是很慢：最终用量到了照常结算，按实际用量扣，多占的退回。
    settled = plan_store.settle(
        late["attempt_id"],
        late["fence"],
        meter_usage(input=4),
        {"reliable": True, "provider_request_id": "slow"},
    )
    assert settled["status"] == "settled" and settled["consumed_units"] == 4
    resolved = plan_store.resolve_pending(gone["attempt_id"], "admin", "release", "进程已重启")
    assert resolved["status"] == "released"
    final = plan_store.snapshot("student")
    assert final["totals"]["held_units"] == "0" and final["totals"]["pending_units"] == "0"
    assert final["base"]["consumed_units"] == "4"


def test_a_running_execution_ends_up_settled_once_the_admin_has_resolved_its_attempt(
    plan_store, opened, clock
):
    identity = BillingIdentity("student", "suggest-1", "exec-1", "suggestions")
    plan_store.begin_execution(identity, {"x": 1})
    attempt = plan_store.reserve_attempt(identity, "p", "m", 6, "openai_text_v1")
    plan_store.mark_sent(attempt["attempt_id"], attempt["fence"])
    clock[0] += HALF_HOUR_AND_A_BIT
    assert plan_store.sweep_stale_attempts() == 1
    assert plan_store.settlement("suggest-1", "student")["state"] == "pending_reconciliation"
    plan_store.resolve_pending(attempt["attempt_id"], "admin", "release", "进程已重启")
    assert plan_store.settlement("suggest-1", "student")["state"] == "settled"


def test_the_background_sweep_runs_at_most_once_a_minute(plan_store, opened, clock, monkeypatch):
    monkeypatch.setattr(plan_store_module, "get_plan_store", lambda: plan_store)
    monkeypatch.setattr(plan_store_module, "_last_sweep", float("-inf"))
    dispatched(plan_store)
    clock[0] += HALF_HOUR_AND_A_BIT
    assert plan_store_module.sweep_stale_attempts_if_due() == 1
    dispatched(plan_store, 2, "second")
    clock[0] += HALF_HOUR_AND_A_BIT
    # 紧接着的下一次调用被节流：账本里确实有该清扫的，但还没到下一分钟。
    assert plan_store_module.sweep_stale_attempts_if_due() == 0
    assert plan_store_module.sweep_stale_attempts_if_due(min_interval=0) == 1


@pytest.mark.parametrize("older_than", [0, 60])
def test_a_smaller_threshold_sweeps_sooner(plan_store, opened, clock, older_than):
    dispatched(plan_store)
    clock[0] += 61
    assert plan_store.sweep_stale_attempts(older_than) == 1


@pytest.mark.asyncio
async def test_the_recovery_loop_runs_the_sweep_and_survives_a_ledger_error(monkeypatch):
    from deeptutor.app.container import ApplicationContainer

    container = ApplicationContainer.build()
    monkeypatch.setattr(container, "_local_users", lambda: [])
    calls: list[str] = []
    monkeypatch.setattr(
        plan_store_module, "sweep_stale_attempts_if_due", lambda: calls.append("ok")
    )
    await container.recover_once()
    assert calls == ["ok"]

    def broken() -> int:
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(plan_store_module, "sweep_stale_attempts_if_due", broken)
    await container.recover_once()  # 账本出错只记日志，不拖垮回合恢复
