import json
import multiprocessing
from pathlib import Path
import sqlite3

import pytest

from deeptutor.services.plans.access import BillingIdentity, PlanAccessError
from deeptutor.services.plans.store import WEEK_SECONDS, PlanStore
from tests.services.plans.conftest import install_price_catalog, meter_usage


def payer(operation="turn"):
    return BillingIdentity("student", operation, operation, "fixture")


def reserve(store, units=12, operation="turn"):
    return store.reserve_attempt(payer(operation), "p", "m", units, "openai_text_v1")


def settle(store, attempt, count=6):
    return store.settle(
        attempt["attempt_id"],
        attempt["fence"],
        meter_usage(input=count),
        {"reliable": True, "provider_request_id": "fixture"},
    )


def test_reservation_transaction_failure_cannot_hold_points_or_dispatch(plan_store, opened):
    before = plan_store.snapshot("student")
    with sqlite3.connect(plan_store.path) as db:
        db.execute(
            "CREATE TRIGGER refuse_attempt BEFORE INSERT ON attempts BEGIN SELECT RAISE(ABORT, 'fault'); END"
        )
    outgoing = []
    with pytest.raises(PlanAccessError) as error:
        attempt = reserve(plan_store, 6)
        plan_store.mark_sent(attempt["attempt_id"], attempt["fence"])
        outgoing.append(attempt)
    assert error.value.code == "ledger_unavailable" and outgoing == []
    assert plan_store.snapshot("student") == before


def test_connection_failure_is_closed_and_corrupt_week_cannot_dispatch(
    plan_store, opened, monkeypatch
):
    with sqlite3.connect(plan_store.path) as db:
        row = db.execute("SELECT id, body FROM periods").fetchone()
        body = json.loads(row[1])
        body["weeks"]["0"]["pending_units"] = 1
        db.execute("UPDATE periods SET body=? WHERE id=?", (json.dumps(body), row[0]))
    with pytest.raises(PlanAccessError) as inconsistent:
        reserve(plan_store, 1)
    assert inconsistent.value.code == "ledger_inconsistent"
    with sqlite3.connect(plan_store.path) as db:
        assert db.execute("SELECT COUNT(*) FROM attempts").fetchone()[0] == 0

    def unavailable(*args, **kwargs):
        raise sqlite3.OperationalError("isolated connection fault")

    monkeypatch.setattr(sqlite3, "connect", unavailable)
    with pytest.raises(PlanAccessError) as offline:
        reserve(plan_store, 1)
    assert offline.value.code == "ledger_unavailable"


def test_consumes_only_own_normal_hold_once(plan_store, addon):
    attempt = reserve(plan_store)
    assert attempt["holds"]["base_units"] == 8
    assert attempt["holds"]["addons"][0]["units"] == 4
    plan_store.mark_sent(attempt["attempt_id"], attempt["fence"])
    result = settle(plan_store, attempt)
    assert settle(plan_store, attempt) == result
    snapshot = plan_store.snapshot("student")
    assert snapshot["base"]["consumed_units"] == snapshot["week"]["consumed_units"] == "6"
    assert snapshot["base"]["reserved_units"] == "0"
    assert snapshot["addons"][0]["consumed_units"] == "0"
    assert snapshot["addons"][0]["available_units"] == "4"


def test_multiple_addons_settle_fifo_without_spending_another_attempt_hold(
    plan_store,
    addon,
    template,
    clock,
):
    clock[0] += 1
    second = template(operation="second-package", kind="addon", grant="0.000006")
    current = plan_store.snapshot("student")
    plan_store.apply_action(
        "admin",
        {
            "action": "addon",
            "account_id": "student",
            "operation_id": "second-grant",
            "source_note": "offline second purchase",
            "template_id": second["template_id"],
            "version": second["version"],
            "period_id": current["period_id"],
            "expected_revision": current["entitlement_revision"],
        },
    )
    first_id, second_id = (p["grant_id"] for p in plan_store.snapshot("student")["addons"])
    other = reserve(plan_store, 10, "other")
    other = plan_store.mark_sent(other["attempt_id"], other["fence"])
    mine = reserve(plan_store, 7, "mine")
    assert other["holds"] == {"base_units": 8, "addons": [{"grant_id": first_id, "units": 2}]}
    assert mine["holds"] == {
        "base_units": 0,
        "addons": [{"grant_id": first_id, "units": 2}, {"grant_id": second_id, "units": 5}],
    }
    plan_store.mark_sent(mine["attempt_id"], mine["fence"])
    result = settle(plan_store, mine, 4)
    assert settle(plan_store, mine, 4) == result
    snapshot = plan_store.snapshot("student")
    assert snapshot["base"]["consumed_units"] == snapshot["week"]["consumed_units"] == "0"
    assert snapshot["base"]["reserved_units"] == snapshot["week"]["reserved_units"] == "8"
    assert [
        (p["consumed_units"], p["reserved_units"], p["available_units"]) for p in snapshot["addons"]
    ] == [("2", "2", "0"), ("2", "0", "4")]
    with sqlite3.connect(plan_store.path) as db:
        saved_other = json.loads(
            db.execute("SELECT body FROM attempts WHERE id=?", (other["attempt_id"],)).fetchone()[0]
        )
    assert saved_other == other
    assert settle(plan_store, other, 9)["consumed_units"] == 9
    final = plan_store.snapshot("student")
    assert final["week"]["consumed_units"] == "8"
    assert [p["consumed_units"] for p in final["addons"]] == ["3", "2"]
    assert final["totals"]["held_units"] == "0"


def test_unknown_never_refunds_or_redispatches_and_old_week_stays_old(plan_store, addon, clock):
    attempt = reserve(plan_store)
    plan_store.mark_sent(attempt["attempt_id"], attempt["fence"])
    plan_store.pending(attempt["attempt_id"], attempt["fence"], "timeout")
    plan_store.pending(attempt["attempt_id"], attempt["fence"], "timeout")
    with pytest.raises(PlanAccessError):
        plan_store.mark_sent(attempt["attempt_id"], attempt["fence"])
    clock[0] += WEEK_SECONDS
    before = plan_store.snapshot("student")
    assert before["totals"]["pending_units"] == "12"
    assert before["week"]["remaining_units"] == "8"
    settle(plan_store, attempt)
    after = plan_store.snapshot("student")
    assert after["week"]["consumed_units"] == "0" and after["week"]["remaining_units"] == "8"
    assert after["base"]["consumed_units"] == "6"


def test_unsent_cross_boundary_releases_then_new_attempt(plan_store, addon, clock):
    old = reserve(plan_store)
    clock[0] += WEEK_SECONDS
    with pytest.raises(PlanAccessError) as rejected:
        plan_store.mark_sent(old["attempt_id"], old["fence"])
    assert rejected.value.code == "admission_changed"
    new = reserve(plan_store)
    assert new["attempt_id"] != old["attempt_id"] and new["snapshot"]["week_index"] == 1


def test_week_boundary_between_rate_and_hold_is_refused_not_misfiled(plan_store, opened, clock):
    """取费率和占点数之间恰好跨过周界：不能把占用记进新一周而 attempt 冻结在旧一周。"""
    original = plan_store._model_rate

    def crossing(*args, **kwargs):
        rate = original(*args, **kwargs)
        clock[0] += WEEK_SECONDS  # 周界就在刚取完费率之后
        return rate

    plan_store._model_rate = crossing
    try:
        with pytest.raises(PlanAccessError) as refused:
            reserve(plan_store, 6)
    finally:
        plan_store._model_rate = original
    assert refused.value.code == "admission_changed"
    snap = plan_store.snapshot("student")
    assert snap["totals"]["held_units"] == "0" and snap["week"]["index"] == 1
    # 调用方（begin_plan_attempt）会重试：这一次占用和冻结的周一致，也能正常释放。
    fresh = reserve(plan_store, 6, "retry")
    assert fresh["snapshot"]["week_index"] == 1
    plan_store.release_unsent(fresh["attempt_id"], fresh["fence"])
    assert plan_store.snapshot("student")["totals"]["held_units"] == "0"


def test_expired_release_cannot_enter_new_period(plan_store, addon, clock):
    attempt = reserve(plan_store)
    plan_store.mark_sent(attempt["attempt_id"], attempt["fence"])
    clock[0] += 15 * 86400
    settle(plan_store, attempt)
    snap = plan_store.snapshot("student")
    assert (
        snap["base"]["expired_units"] == "94" and snap["totals"]["admission_available_units"] == "0"
    )


def test_bad_usage_keeps_holds_and_bound_violation_stops_meter(plan_store, addon):
    attempt = reserve(plan_store)
    plan_store.mark_sent(attempt["attempt_id"], attempt["fence"])
    pending = plan_store.settle(
        attempt["attempt_id"], attempt["fence"], {"input": 1}, {"reliable": True}
    )
    assert pending["status"] == "pending_reconciliation"
    with pytest.raises(PlanAccessError) as exceeded:
        settle(plan_store, attempt, 13)
    assert exceeded.value.code == "upper_bound_exceeded"
    assert plan_store.snapshot("student")["totals"]["held_units"] == "12"
    with pytest.raises(PlanAccessError) as disabled:
        reserve(plan_store, 1, "new")
    assert disabled.value.code == "meter_disabled"


def _compete(path, now, operation, barrier, queue):
    patch = pytest.MonkeyPatch()
    install_price_catalog(patch)
    store = PlanStore(Path(path), clock=lambda: now)
    barrier.wait()
    try:
        attempt = reserve(store, 12, operation)
        store.mark_sent(attempt["attempt_id"], attempt["fence"])
        queue.put(1)  # Counting outgoing spy: only a committed admission can reach it.
    except PlanAccessError:
        queue.put(0)


@pytest.mark.parametrize(
    "bottleneck,total,weekly,grant",
    [
        ("total", "0.000012", "0.000100", None),
        ("weekly", "0.000100", "0.000012", None),
        ("addon", "0.000100", "0.000008", "0.000012"),
    ],
)
def test_two_processes_share_last_normal_week_and_addon(
    plan_store,
    template,
    clock,
    bottleneck,
    total,
    weekly,
    grant,
):
    plan = template(total=total, weekly=weekly)
    plan_store.apply_action(
        "admin",
        {
            "action": "activate",
            "account_id": "student",
            "operation_id": "open",
            "source_note": "offline fixture approval",
            "template_id": plan["template_id"],
            "version": plan["version"],
            "period_id": None,
            "expected_revision": None,
        },
    )
    if grant:
        used = reserve(plan_store, 8, "old-week-use")
        plan_store.mark_sent(used["attempt_id"], used["fence"])
        settle(plan_store, used, 8)
        package = template(operation="package", kind="addon", grant=grant)
        current = plan_store.snapshot("student")
        plan_store.apply_action(
            "admin",
            {
                "action": "addon",
                "account_id": "student",
                "operation_id": "grant",
                "source_note": "offline fixture purchase",
                "template_id": package["template_id"],
                "version": package["version"],
                "period_id": current["period_id"],
                "expected_revision": current["entitlement_revision"],
            },
        )
    before = plan_store.snapshot("student")
    assert before["totals"]["admission_available_units"] == "12"
    if bottleneck == "total":
        assert (
            before["base"]["available_units"] == "12" and before["week"]["remaining_units"] == "100"
        )
    elif bottleneck == "weekly":
        assert (
            before["base"]["available_units"] == "100" and before["week"]["remaining_units"] == "12"
        )
    else:
        assert (
            before["week"]["remaining_units"] == "0"
            and before["totals"]["addon_available_units"] == "12"
        )
    context = multiprocessing.get_context("spawn")
    barrier, queue = context.Barrier(2), context.Queue()
    workers = [
        context.Process(
            target=_compete, args=(str(plan_store.path), clock[0], str(i), barrier, queue)
        )
        for i in range(2)
    ]
    for worker in workers:
        worker.start()
    for worker in workers:
        worker.join(20)
        assert worker.exitcode == 0
    assert sum(queue.get(timeout=2) for _ in workers) == 1
    assert plan_store.snapshot("student")["totals"]["held_units"] == "12"
