import json

import pytest

from deeptutor.services.plans.points import charge_units, parse_points, public_units
from tests.services.plans.conftest import meter_usage


def test_fixed_precision_and_one_attempt_rounding():
    assert parse_points("100000000000000000000.000001") == 100000000000000000000000001
    assert charge_units({"input": 1, "output": 1}, {"input": 1, "output": 1}) == 1
    assert public_units({"total_units": 2**80})["total_units"] == str(2**80)


@pytest.mark.parametrize(
    "value", [1, 0.1, "1e3", "-1", "1.0000001", "NaN", " 1", True, "１２", "١٢"]
)
def test_invalid_admin_decimal(value):
    with pytest.raises(ValueError):
        parse_points(value)


@pytest.mark.parametrize(
    "usage,rates",
    [
        ({"input": 0}, {"input": 1, "output": 1}),
        ({"estimated": 2}, {"estimated": 1}),
        ({"input": -1}, {"input": 1}),
        ({"input": 1.5}, {"input": 1}),
        ({"input": True}, {"input": 1}),
    ],
)
def test_unreliable_categories_are_not_free(usage, rates):
    with pytest.raises(ValueError):
        charge_units(usage, rates)


def test_management_and_execution_ids_share_one_namespace(plan_store, template):
    from deeptutor.services.plans.access import BillingIdentity, PlanAccessError

    identity = BillingIdentity("student", "same-id", "execution", "offline_fixture")
    plan_store.begin_execution(identity, {"request": "student"})
    with pytest.raises(PlanAccessError) as occupied:
        template(operation="same-id")
    assert occupied.value.code == "operation_conflict"
    template(operation="admin-id")
    with pytest.raises(PlanAccessError) as occupied:
        plan_store.begin_execution(
            BillingIdentity("student", "admin-id", "execution", "offline_fixture"), {}
        )
    assert occupied.value.code == "operation_conflict"


def test_receipt_is_bound_immutable_and_rejects_unverified_payload(plan_store, opened):
    from deeptutor.services.plans.access import BillingIdentity, PlanAccessError

    attempt = plan_store.reserve_attempt(
        BillingIdentity("student", "receipt", "execution", "offline_fixture"),
        "p",
        "m",
        4,
        "openai_text_v1",
        wire_api="chat",
    )
    plan_store.mark_sent(attempt["attempt_id"], attempt["fence"])
    evidence = {
        "reliable": True,
        "source": "provider_raw_usage",
        "meter_id": "openai_text_v1",
        "wire_api": "chat",
        "provider_request_id": None,
        "provider_response_id": None,
    }
    usage = meter_usage(input=2)
    for invalid in (
        {**evidence, "prompt": "never persist"},
        {**evidence, "wire_api": "responses"},
        {**evidence, "provider_request_id": 42},
    ):
        with pytest.raises(PlanAccessError) as captured:
            plan_store.save_server_receipt(attempt["attempt_id"], attempt["fence"], usage, invalid)
        assert captured.value.code == "receipt_invalid"
    original = plan_store.save_server_receipt(
        attempt["attempt_id"], attempt["fence"], usage, evidence
    )
    assert (
        plan_store.save_server_receipt(attempt["attempt_id"], attempt["fence"], usage, evidence)
        == original
    )
    with pytest.raises(PlanAccessError) as captured:
        with plan_store._transaction() as db:
            db.execute("UPDATE attempt_receipts SET body='{}'")
    assert captured.value.code == "ledger_unavailable"
    with plan_store._transaction() as db:
        assert db.execute("SELECT conflicted FROM attempt_receipts").fetchone()[0] == 0


def test_receipt_fence_and_binding_cannot_cross_attempts(plan_store, opened):
    from deeptutor.services.plans.access import BillingIdentity, PlanAccessError
    from deeptutor.services.plans.store import digest

    first_identity = BillingIdentity("student", "cross-a", "execution-a", "offline_fixture")
    second_identity = BillingIdentity("student", "cross-b", "execution-b", "offline_fixture")
    plan_store.begin_execution(first_identity, {"request": "a"})
    plan_store.begin_execution(second_identity, {"request": "b"})
    first = plan_store.reserve_attempt(
        first_identity, "p", "m", 4, "openai_text_v1", wire_api="chat"
    )
    second = plan_store.reserve_attempt(
        second_identity, "p", "m", 4, "openai_text_v1", wire_api="chat"
    )
    plan_store.mark_sent(first["attempt_id"], first["fence"])
    plan_store.mark_sent(second["attempt_id"], second["fence"])
    usage = meter_usage(input=2)
    evidence = {
        "reliable": True,
        "source": "provider_raw_usage",
        "meter_id": "openai_text_v1",
        "wire_api": "chat",
        "provider_request_id": "fixture-a",
        "provider_response_id": None,
    }
    before = plan_store.snapshot("student")
    with pytest.raises(PlanAccessError) as wrong_receipt_fence:
        plan_store.save_server_receipt(first["attempt_id"], second["fence"], usage, evidence)
    assert wrong_receipt_fence.value.code == "attempt_fenced"
    with pytest.raises(PlanAccessError) as wrong_settlement_fence:
        plan_store.settle(second["attempt_id"], first["fence"], usage, evidence)
    assert wrong_settlement_fence.value.code == "attempt_fenced"
    assert plan_store.snapshot("student")["totals"]["held_units"] == before["totals"]["held_units"]

    first_receipt = plan_store.save_server_receipt(
        first["attempt_id"], first["fence"], usage, evidence
    )
    # Simulate a corrupted cross-attempt receipt row; reconciliation must inspect its binding.
    with plan_store._transaction() as db:
        db.execute(
            "INSERT INTO attempt_receipts (attempt_id, proof, body) VALUES (?,?,?)",
            (second["attempt_id"], digest(first_receipt), json.dumps(first_receipt)),
        )
    with pytest.raises(PlanAccessError) as cross_receipt:
        plan_store.reconcile_operation(second_identity.operation_id, "admin")
    assert cross_receipt.value.code == "receipt_conflict"
    pending = plan_store.settlement(second_identity.operation_id, "student")
    assert pending["attempts"][0]["status"] == "pending_reconciliation"
    assert int(pending["held_units"]) == 4

    settled = plan_store.settle(first["attempt_id"], first["fence"], usage, evidence)
    assert settled["status"] == "settled" and settled["consumed_units"] == 2
    final = plan_store.snapshot("student")
    assert final["base"]["consumed_units"] == final["week"]["consumed_units"] == "2"
    assert final["totals"]["held_units"] == "4"


@pytest.mark.parametrize("kind", ["plan", "addon"])
@pytest.mark.parametrize("price", [None, "0", "0.00", "1.01", "9007199254740993.99"])
def test_cash_price_is_exact_cny_and_does_not_change_points(plan_store, template, kind, price):
    saved = template(kind=kind, price=price)
    assert saved["currency"] == "CNY" and saved["price"] == price
    assert saved["total_units" if kind == "plan" else "grant_units"] == (
        "100" if kind == "plan" else "4"
    )
    assert template(kind=kind, price=price) == saved
    assert plan_store.templates() == [saved]


@pytest.mark.parametrize(
    "change",
    [
        {"currency": "USD"},
        {"currency": "cny"},
        {"currency": None},
        {"price": 0},
        {"price": 0.01},
        {"price": True},
        {"price": "-0"},
        {"price": "-1"},
        {"price": "1.001"},
        {"price": "1e2"},
        {"price": "NaN"},
        {"price": "Infinity"},
        {"price": " 1"},
        {"price": "1\n"},
        {"price": "１"},
        {"price": ""},
    ],
)
def test_direct_store_rejects_invalid_cash_without_saving(plan_store, template, change):
    from deeptutor.services.plans.access import PlanAccessError

    for kind in ("plan", "addon"):
        with pytest.raises(PlanAccessError) as captured:
            template(kind=kind, **change)
        assert captured.value.code == "template_invalid"
    assert plan_store.templates() == []
    assert plan_store.operation("save", "admin", is_admin=True)["status"] == "unknown"
