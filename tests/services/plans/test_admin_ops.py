"""运营后台：挂起尝试的人工处理、停用计量器恢复、用量汇总。真实 SQLite，不出网。"""

import json
import sqlite3

import pytest

from deeptutor.services.llm import routing
from deeptutor.services.plans.access import BillingIdentity, PlanAccessError
from deeptutor.services.plans.store import WEEK_SECONDS, iso
from tests.services.plans.conftest import meter_usage


def payer(operation="turn"):
    return BillingIdentity("student", operation, operation, "fixture")


def pending_attempt(store, units=12, operation="turn"):
    attempt = store.reserve_attempt(payer(operation), "p", "m", units, "openai_text_v1")
    store.mark_sent(attempt["attempt_id"], attempt["fence"])
    store.pending(attempt["attempt_id"], attempt["fence"], "stream_interrupted")
    return attempt


def audits(store):
    with sqlite3.connect(store.path) as db:
        return [json.loads(row[0]) for row in db.execute("SELECT body FROM reconciliation_audit")]


def test_pending_list_contains_only_pending_attempts(plan_store, opened):
    held = pending_attempt(plan_store, 2, "held")
    plain = plan_store.reserve_attempt(payer("plain"), "p", "m", 2, "openai_text_v1")
    rows = plan_store.pending_attempts()
    assert [row["attempt_id"] for row in rows] == [held["attempt_id"]]
    assert rows[0]["reason"] == "stream_interrupted" and rows[0]["upper_bound_units"] == "2"
    assert rows[0]["model_id"] == "m" and plain["attempt_id"] not in {r["attempt_id"] for r in rows}


def test_charge_upper_bound_consumes_base_week_and_addon_holds(plan_store, addon):
    attempt = pending_attempt(plan_store)  # 周额度 8 + 加油包 4
    plan_store.begin_execution(payer(), {"fixture": 1})
    plan_store.finish_execution(payer(), "failed")
    result = plan_store.resolve_pending(
        attempt["attempt_id"], "admin", "charge_upper_bound", "超时"
    )
    assert result["status"] == "settled" and result["consumed_units"] == "12"
    snapshot = plan_store.snapshot("student")
    assert snapshot["base"]["consumed_units"] == "8" and snapshot["base"]["reserved_units"] == "0"
    assert snapshot["week"]["consumed_units"] == "8" and snapshot["week"]["pending_units"] == "0"
    assert snapshot["addons"][0]["consumed_units"] == "4"
    assert snapshot["addons"][0]["reserved_units"] == "0"
    assert plan_store.settlement("turn", "student")["state"] == "settled"
    assert plan_store.pending_attempts() == []
    (audit,) = audits(plan_store)
    assert audit["kind"] == "manual_resolution" and audit["actor"] == "admin"
    assert audit["reason"] == "超时" and audit["before"]["status"] == "pending_reconciliation"
    assert audit["after"] == {"status": "settled", "consumed_units": 12}
    assert audit["before"]["holds"]["base_units"] == 8
    assert audit["before"]["holds"]["addons"][0]["units"] == 4
    assert audit["before"]["snapshot"]["week_index"] == 0
    assert audit["before"]["pending_reason"] == "stream_interrupted"
    assert audit["operation_id"] == "turn" and audit["recorded_at"]


def test_release_returns_every_hold_and_is_idempotent(plan_store, addon):
    before = plan_store.snapshot("student")
    attempt = pending_attempt(plan_store)
    first = plan_store.resolve_pending(attempt["attempt_id"], "admin", "release", "上游确认未计费")
    again = plan_store.resolve_pending(attempt["attempt_id"], "admin", "release", "重复提交")
    assert first == again and first["status"] == "released" and first["consumed_units"] == "0"
    after = plan_store.snapshot("student")
    for pool in ("base", "week"):
        for key in ("consumed_units", "reserved_units", "pending_units"):
            assert after[pool][key] == before[pool][key]
    assert after["addons"][0]["available_units"] == before["addons"][0]["available_units"]
    assert len(audits(plan_store)) == 1
    with pytest.raises(PlanAccessError) as conflict:
        plan_store.resolve_pending(attempt["attempt_id"], "admin", "charge_upper_bound", "改主意")
    assert conflict.value.code == "resolution_conflict"


def test_resolution_requires_reason_pending_status_and_known_action(plan_store, opened):
    attempt = plan_store.reserve_attempt(payer(), "p", "m", 2, "openai_text_v1")
    for action, reason, code in (
        ("release", "  ", "reason_required"),
        ("refund_some", "原因", "resolution_invalid"),
        ("release", "原因", "attempt_not_pending"),
    ):
        with pytest.raises(PlanAccessError) as error:
            plan_store.resolve_pending(attempt["attempt_id"], "admin", action, reason)
        assert error.value.code == code
    with pytest.raises(PlanAccessError) as missing:
        plan_store.resolve_pending("nope", "admin", "release", "原因")
    assert missing.value.code == "attempt_missing"
    assert audits(plan_store) == []


def test_late_receipt_cannot_double_charge_a_manual_settlement(plan_store, opened):
    attempt = pending_attempt(plan_store, 4)
    plan_store.resolve_pending(attempt["attempt_id"], "admin", "charge_upper_bound", "超时")
    with pytest.raises(PlanAccessError) as error:
        plan_store.settle(
            attempt["attempt_id"],
            attempt["fence"],
            meter_usage(input=2),
            {"reliable": True, "provider_request_id": "late"},
        )
    assert error.value.code == "settlement_conflict"
    assert plan_store.snapshot("student")["base"]["consumed_units"] == "4"


def test_restore_disabled_meter_makes_model_available_again(plan_store, opened):
    plan_store.disable_meter("openai_text_v1", "upper_bound_exceeded")
    with pytest.raises(PlanAccessError):
        plan_store.model_rate("student", "p", "m")
    assert plan_store.disabled_meter_list() == [
        {"meter_id": "openai_text_v1", "reason": "upper_bound_exceeded"}
    ]
    with pytest.raises(PlanAccessError):
        plan_store.restore_meter("openai_text_v1", "admin", "")
    assert plan_store.restore_meter("openai_text_v1", "admin", "已核对上游")["restored"] is True
    assert plan_store.model_rate("student", "p", "m")["meter_id"] == "openai_text_v1"
    assert plan_store.restore_meter("openai_text_v1", "admin", "重复")["restored"] is False
    (audit,) = audits(plan_store)
    assert audit["kind"] == "meter_restored" and audit["disabled_reason"] == "upper_bound_exceeded"


def test_switched_away_calls_cost_the_operator_but_not_the_student(plan_store, opened):
    """换家时放弃的那次：学生一分不扣，后台按真实用量算成本；没读到用量的单独数出来，不当成 0。"""
    evidence = {"reliable": True, "x": 1}
    calls = {}
    for name in ("answered", "late", "refused", "silent"):
        calls[name] = plan_store.reserve_attempt(payer(name), "p", "m", 2, "openai_text_v1")
        plan_store.mark_sent(calls[name]["attempt_id"], calls[name]["fence"])
        if name != "answered":
            plan_store.waive_attempt(calls[name]["attempt_id"], calls[name]["fence"])
    held = plan_store.snapshot("student")["base"]
    assert (held["reserved_units"], held["consumed_units"]) == ("2", "0")  # 只剩还没结算的那次

    def key(name):
        return calls[name]["attempt_id"], calls[name]["fence"]

    plan_store.settle(*key("answered"), meter_usage(input=2), evidence)
    plan_store.settle(*key("late"), meter_usage(input=1), evidence)
    plan_store.settle(*key("late"), meter_usage(input=1), evidence)  # 重复上报同一份用量没有影响
    with pytest.raises(PlanAccessError) as changed:
        plan_store.settle(*key("late"), meter_usage(input=2), evidence)
    assert changed.value.code == "settlement_conflict"
    plan_store.release_rejected(*key("refused"), 503)
    assert plan_store.waive_attempt(*key("answered"))["status"] == "settled"  # 答上的那次不受影响

    base = plan_store.snapshot("student")["base"]
    assert (base["reserved_units"], base["consumed_units"]) == ("0", "2")
    total = plan_store.usage_summary(None, None, "account")["total"]
    assert (total["settled"], total["released"], total["waived"], total["waived_unknown"]) == (
        1,
        3,
        3,
        1,
    )
    assert total["consumed_units"] == "2" and total["cost_cny"] == "0.000003"
    rows = {
        row["operation_id"]: (row["waived"], row["consumed_units"], row["cost_cny"])
        for row in plan_store.usage_attempts(None, None)["items"]
    }
    assert rows == {
        "answered": (False, "2", "0.000002"),
        "late": (True, "0", "0.000001"),
        "refused": (True, "0", "0.000000"),
        "silent": (True, "0", None),
    }


def test_usage_summary_matches_ledger_and_unknown_cost_is_not_zero(plan_store, opened, clock):
    started = iso(clock[0])
    done = plan_store.reserve_attempt(payer("done"), "p", "m", 6, "openai_text_v1")
    plan_store.mark_sent(done["attempt_id"], done["fence"])
    plan_store.settle(
        done["attempt_id"], done["fence"], meter_usage(input=5), {"reliable": True, "x": 1}
    )
    pending_attempt(plan_store, 1, "held")
    gone = plan_store.reserve_attempt(payer("gone"), "p", "m", 1, "openai_text_v1")
    plan_store.release_unsent(gone["attempt_id"], gone["fence"])
    clock[0] += 60
    later = iso(clock[0])
    plan_store.reserve_attempt(payer("later"), "p", "m", 1, "openai_text_v1")

    summary = plan_store.usage_summary(None, None, "account")
    total = summary["total"]
    assert (total["calls"], total["settled"], total["pending"], total["released"]) == (4, 1, 1, 1)
    assert total["running"] == 1
    assert total["consumed_units"] == plan_store.snapshot("student")["base"]["consumed_units"]
    # 5 个单位 = 0.000005 点；1 元 = 1 点。
    assert total["cost_cny"] == "0.000005" and summary["groups"][0]["key"] == "student"

    # 时间边界：起点包含、终点不含。
    assert plan_store.usage_summary(started, later, "model")["total"]["calls"] == 3
    assert plan_store.usage_summary(later, None, "relay")["groups"][0]["key"] == "p"
    with pytest.raises(PlanAccessError):
        plan_store.usage_summary("yesterday", None, "account")

    detail = plan_store.usage_attempts(None, None, status="settled")
    assert detail["total"] == 1 and detail["items"][0]["cost_cny"] == "0.000005"
    page = plan_store.usage_attempts(None, None, limit=2)
    assert page["total"] == 4 and len(page["items"]) == 2
    assert page["items"][0]["operation_id"] == "later"
    assert (
        plan_store.usage_attempts(None, None, status="pending_reconciliation")["items"][0][
            "cost_cny"
        ]
        is None
    )

    with sqlite3.connect(plan_store.path) as db:
        body = json.loads(
            db.execute("SELECT body FROM attempts WHERE id=?", (done["attempt_id"],)).fetchone()[0]
        )
        body["rate"]["provenance"].pop("points_per_cny")
        db.execute("UPDATE attempts SET body=? WHERE id=?", (json.dumps(body), done["attempt_id"]))
    unknown = plan_store.usage_summary(None, None, "account")
    assert unknown["total"]["cost_cny"] is None and unknown["total"]["consumed_units"] == "5"


def test_relay_status_snapshot_reports_pause_reason_and_speed(monkeypatch):
    routing.reset_routing_state()
    now = [1000.0]
    monkeypatch.setattr(routing, "_clock", lambda: now[0])
    for _ in range(routing.BREAKER_THRESHOLD):
        routing.record_failure(("relay-a", "m"), "server")
    routing.record_failure(("relay-b", "m"), "quota")
    now[0] += 10
    rows = {row["profile_id"]: row for row in routing.status_snapshot()}
    assert rows["relay-a"]["unavailable_reason"] == "breaker"
    assert rows["relay-a"]["unavailable_seconds"] == routing.BREAKER_SECONDS - 10
    assert rows["relay-b"]["balance_ratio"] == 0.0 and rows["relay-b"]["balance_age_seconds"] == 10
    assert (
        rows["relay-a"]["average_seconds"] is None and rows["relay-a"]["consecutive_failures"] == 3
    )
    now[0] += 4000
    assert all(row["unavailable_reason"] is None for row in routing.status_snapshot())
    routing.reset_routing_state()


def raw_week(store, index):
    with sqlite3.connect(store.path) as db:
        period = json.loads(db.execute("SELECT body FROM periods").fetchone()[0])
    return period["weeks"][str(index)]


@pytest.mark.parametrize("action", ["charge_upper_bound", "release"])
def test_resolution_after_the_week_ended_stays_in_the_original_week(
    plan_store, addon, clock, action
):
    attempt = pending_attempt(plan_store)  # 周额度 8 + 加油包 4
    clock[0] += WEEK_SECONDS
    plan_store.resolve_pending(attempt["attempt_id"], "admin", action, "跨周处理")
    charged = action == "charge_upper_bound"
    old = raw_week(plan_store, 0)
    assert old["consumed_units"] == (8 if charged else 0)
    assert old["reserved_units"] == old["pending_units"] == 0
    snapshot = plan_store.snapshot("student")
    # 退回的点数不进入新的一周：新周额度仍是 8，未被占用也未被扣。
    assert snapshot["week"]["index"] == 1 and snapshot["week"]["consumed_units"] == "0"
    assert snapshot["week"]["remaining_units"] == "8"
    assert snapshot["base"]["consumed_units"] == ("8" if charged else "0")
    assert snapshot["addons"][0]["consumed_units"] == ("4" if charged else "0")
    assert snapshot["totals"]["held_units"] == "0"


@pytest.mark.parametrize("action", ["charge_upper_bound", "release"])
def test_resolution_after_the_plan_expired_never_returns_points_to_use(
    plan_store, addon, clock, action
):
    attempt = pending_attempt(plan_store)
    clock[0] += 15 * 86400  # 套餐 15 天，已到期
    plan_store.resolve_pending(attempt["attempt_id"], "admin", action, "到期后处理")
    charged = action == "charge_upper_bound"
    snapshot = plan_store.snapshot("student")
    assert snapshot["base"]["consumed_units"] == ("8" if charged else "0")
    assert snapshot["base"]["expired_units"] == ("92" if charged else "100")
    assert snapshot["addons"][0]["consumed_units"] == ("4" if charged else "0")
    assert snapshot["addons"][0]["expired_units"] == ("0" if charged else "4")
    assert snapshot["totals"]["admission_available_units"] == "0"
    assert snapshot["totals"]["held_units"] == "0"
