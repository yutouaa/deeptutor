import sqlite3

import pytest

from deeptutor.services.plans.access import BillingIdentity, PlanAccessError
from deeptutor.services.plans.store import WEEK_SECONDS
from tests.services.plans.conftest import meter_usage


def action(store, template, operation, name="upgrade"):
    snapshot = store.snapshot("student")
    return {
        "action": name,
        "account_id": "student",
        "operation_id": operation,
        "source_note": "fixture approval",
        "template_id": template["template_id"],
        "version": template["version"],
        "period_id": snapshot["period_id"],
        "expected_revision": snapshot["entitlement_revision"],
    }


def test_upgrade_is_incremental_and_same_operation_wins_before_cas(plan_store, template, opened):
    before = plan_store.snapshot("student")
    middle = template(operation="middle", level=2, total="0.000150", weekly="0.000020")
    request = action(plan_store, middle, "up1")
    first = plan_store.apply_action("admin", request)
    assert first["delta_units"] == "50"
    assert plan_store.apply_action("admin", request) == first
    high = template(operation="high", level=3, total="0.000180", weekly="0.000030")
    assert plan_store.apply_action("admin", action(plan_store, high, "up2"))["delta_units"] == "30"
    after = plan_store.snapshot("student")
    assert after["base"]["issued_units"] == "180"
    assert (after["started_at"], after["expires_at"]) == (
        before["started_at"],
        before["expires_at"],
    )
    with pytest.raises(PlanAccessError) as conflict:
        plan_store.apply_action("admin", {**request, "operation_id": "racing"})
    assert conflict.value.code == "revision_conflict"
    with pytest.raises(PlanAccessError, match="different"):
        plan_store.apply_action("admin", {**request, "source_note": "changed"})


@pytest.mark.parametrize(
    "level,total,weekly",
    [(1, "0.000100", "0.000010"), (2, "0.000090", "0.000010"), (2, "0.000150", "0.000007")],
)
def test_invalid_upgrades_leave_balance(plan_store, template, opened, level, total, weekly):
    target = template(operation="target", level=level, total=total, weekly=weekly)
    before = plan_store.snapshot("student")
    with pytest.raises(PlanAccessError):
        plan_store.apply_action("admin", action(plan_store, target, "invalid"))
    assert plan_store.snapshot("student") == before


def test_upgrade_retains_consumed_pending_other_holds_addons_and_attempt_rates(
    plan_store,
    template,
    addon,
):
    def attempt(operation, units):
        identity = BillingIdentity("student", operation, operation, "offline_fixture")
        saved = plan_store.reserve_attempt(identity, "p", "m", units, "openai_text_v1")
        return plan_store.mark_sent(saved["attempt_id"], saved["fence"])

    consumed = attempt("completed", 3)
    plan_store.settle(
        consumed["attempt_id"], consumed["fence"], meter_usage(input=2), {"reliable": True}
    )
    pending = attempt("pending", 8)
    plan_store.pending(pending["attempt_id"], pending["fence"], "timeout")
    attempt("other-hold", 1)
    before = plan_store.snapshot("student")
    with sqlite3.connect(plan_store.path) as db:
        original_attempts = dict(db.execute("SELECT id, body FROM attempts"))
    target = template(
        operation="higher",
        level=2,
        total="0.000150",
        weekly="0.000020",
        models=[
            {
                "profile_id": "p",
                "model_id": "m",
                "meter_id": "openai_text_v1",
                "rates": {"input": "2", "output": "3"},
            }
        ],
    )
    result = plan_store.apply_action("admin", action(plan_store, target, "upgrade"))
    after = plan_store.snapshot("student")
    assert result["delta_units"] == "50"
    assert (
        after["period_id"],
        after["started_at"],
        after["expires_at"],
        after["next_reset_at"],
    ) == (before["period_id"], before["started_at"], before["expires_at"], before["next_reset_at"])
    assert after["entitlement_revision"] == before["entitlement_revision"] + 1
    assert after["base"]["issued_units"] == "150" and after["base"]["available_units"] == "142"
    for key in ("consumed_units", "reserved_units", "pending_units", "expired_units"):
        assert after["base"][key] == before["base"][key]
    assert after["base"]["consumed_units"] == "2" and after["base"]["reserved_units"] == "6"
    assert after["week"] == {**before["week"], "limit_units": "20", "remaining_units": "12"}
    assert after["addons"] == before["addons"]
    assert after["totals"]["held_units"] == before["totals"]["held_units"] == "9"
    assert after["totals"]["pending_units"] == before["totals"]["pending_units"] == "8"
    with sqlite3.connect(plan_store.path) as db:
        assert dict(db.execute("SELECT id, body FROM attempts")) == original_attempts
    settled = plan_store.settle(
        pending["attempt_id"], pending["fence"], meter_usage(input=7), {"reliable": True}
    )
    assert settled["consumed_units"] == 7
    assert settled["snapshot"] == pending["snapshot"] and settled["rate"] == pending["rate"]
    assert plan_store.model_rate("student", "p", "m")["rates"]["input"] == 2_000_000


def test_independent_addons_and_no_overlap_or_carry(plan_store, addon, clock):
    request = action(plan_store, addon, "another", "addon")
    original = plan_store.apply_action("admin", request)
    assert plan_store.apply_action("admin", request) == original
    snap = plan_store.snapshot("student")
    assert len(snap["addons"]) == 2
    assert snap["totals"]["addon_available_units"] == "8"
    plan = snap["plan"]
    open_request = {
        "action": "activate",
        "account_id": "student",
        "operation_id": "open-new",
        "source_note": "fixture",
        "template_id": plan["template_id"],
        "version": plan["version"],
        "period_id": None,
        "expected_revision": None,
    }
    with pytest.raises(PlanAccessError, match="active"):
        plan_store.apply_action("admin", open_request)
    clock[0] += 15 * 86400
    old = plan_store.snapshot("student")
    assert old["status"] == "expired" and old["next_reset_at"] is None and old["week"] is None
    new = plan_store.apply_action("admin", open_request)["snapshot"]
    assert new["base"]["issued_units"] == "100" and new["addons"] == []


def test_half_open_last_week_has_no_future_reset(plan_store, opened, clock):
    start = clock[0]
    assert plan_store.snapshot("student")["week"]["index"] == 0
    clock[0] = start + WEEK_SECONDS
    assert plan_store.snapshot("student")["week"]["index"] == 1
    clock[0] = start + 2 * WEEK_SECONDS
    snap = plan_store.snapshot("student")
    assert snap["week"]["index"] == 2 and snap["next_reset_at"] is None


@pytest.mark.parametrize("duration,week_index", [(7, 0), (14, 1), (6, 0)])
def test_next_boundary_at_or_after_expiry_never_announces_a_new_week(
    plan_store,
    template,
    clock,
    duration,
    week_index,
):
    start = clock[0]
    plan = template(duration=duration)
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
    clock[0] = start + week_index * WEEK_SECONDS
    current = plan_store.snapshot("student")
    assert current["status"] == "active" and current["week"]["index"] == week_index
    assert current["week"]["expires_at"] == current["expires_at"]
    assert current["next_reset_at"] is None
    with sqlite3.connect(plan_store.path) as db:
        original_period = db.execute("SELECT body FROM periods").fetchone()[0]
    clock[0] = start + duration * 86400
    expired = plan_store.snapshot("student")
    assert (
        expired["status"] == "expired"
        and expired["week"] is None
        and expired["next_reset_at"] is None
    )
    assert expired["totals"]["admission_available_units"] == "0"
    with sqlite3.connect(plan_store.path) as db:
        assert db.execute("SELECT body FROM periods").fetchone()[0] == original_period


def test_retirement_preserves_entitlement_and_denies_new_operations(plan_store, opened, template):
    retired = template(
        operation="retire", template_id=opened["template_id"], expected_revision=1, enabled=False
    )
    assert retired["version"] == 2
    assert plan_store.model_rate("student", "p", "m")["meter_id"] == "openai_text_v1"
    with pytest.raises(PlanAccessError, match="enabled"):
        plan_store.preview(
            {
                "action": "activate",
                "account_id": "other",
                "template_id": opened["template_id"],
                "version": 1,
            }
        )
