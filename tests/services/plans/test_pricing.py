"""原生人民币导入/真实绑定/整数费用的隔离fixture，非供应商价格验证。"""

from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import json
import sqlite3
from threading import Barrier

import pytest

from deeptutor.services.plans import pricing
from deeptutor.services.plans.access import BillingIdentity, PlanAccessError
from deeptutor.services.plans.points import charge_units
from tests.services.plans.conftest import make_priced_payload, meter_usage


def price_document():
    return {
        "schema_version": 1,
        "currency": "CNY",
        "unit": "1M_tokens",
        "entries": [
            {
                "provider_name": "openai",
                "profile_id": "p",
                "model_id": "m",
                "supplier_model": "gpt-4o-mini",
                "source_url": "https://fixture.invalid/native-cny",
                "checked_at": "2026-10-15T08:00:00+08:00",
                "effective_from": "2026-10-01T00:00:00Z",
                "effective_until": None,
                "billing_time_basis": "request_start",
                "billing_time_basis_source": "离线fixture计费合同",
                "pricing": {
                    "kind": "flat",
                    "categories": {
                        "input": {"status": "priced", "price_cny": "0.123456"},
                        "cache_read": {"status": "priced", "price_cny": "0.010001"},
                        "output": {"status": "priced", "price_cny": "0.200000"},
                        "cache_write": {
                            "status": "not_applicable",
                            "contract_evidence": "fixture无缓存写入类别",
                        },
                        "reasoning": {
                            "status": "included",
                            "included_in": "output",
                            "contract_evidence": "fixture推理为output子集",
                        },
                    },
                },
            }
        ],
    }


def entry():
    normalized, blockers = pricing.normalize_document(price_document())
    assert not blockers
    return {**normalized["entries"][0], "price_version": "fixture-price-1"}


def bands_document():
    document = price_document()
    categories = document["entries"][0]["pricing"]["categories"]
    discounted = deepcopy(categories)
    discounted["input"]["price_cny"] = "0.010000"
    document["entries"][0]["pricing"] = {
        "kind": "daily_bands",
        "timezone": "Asia/Shanghai",
        "bands": [
            {"start": "08:00", "end": "24:00", "categories": deepcopy(categories)},
            {"start": "00:00", "end": "02:00", "categories": deepcopy(categories)},
            {"start": "02:00", "end": "08:00", "categories": discounted},
        ],
    }
    return document


def test_exact_rates_and_single_total_rounding_and_native_cash():
    row = entry()
    derived = pricing.derive_model(row, "7")
    rates = derived["rates"]
    assert (rates["input"], rates["cache_read"], rates["output"]) == (864192, 70007, 1400000)
    usage = {"input": 3, "cache_read": 1, "output": 5, "cache_write": 0, "reasoning": 0}
    assert charge_units(usage, rates) == 10
    quote = pricing.cash_quote(row, started_at="2026-10-15T00:00:00Z", usage=usage)
    assert quote["cost_cny"] == "0.000001380369"
    assert quote["estimated"] is True
    assert quote["price_cny"]["version"] == "fixture-price-1"
    assert quote["categories"]["reasoning"]["included_in"] == "output"


@pytest.mark.parametrize(
    "value", [0.1, 1, True, "-1", "+1", "1e2", "NaN", "Infinity", "１", "0.0000001", "1" * 19]
)
def test_decimal_rejects_float_unicode_precision_and_length(value):
    with pytest.raises(ValueError):
        pricing.parse_decimal_6(value)


@pytest.mark.parametrize("value", [None, 1, True, "0", "-1", "+1", "1.0", "1e3", "１", "1" * 19])
def test_conversion_has_no_default_or_number_coercion(value):
    with pytest.raises(ValueError):
        pricing.parse_conversion(value)


def test_big_integer_rates_and_price_normalization_are_exact():
    document = price_document()
    document["entries"][0]["pricing"]["categories"]["input"]["price_cny"] = (
        "999999999999999999.999999"
    )
    normalized, blockers = pricing.normalize_document(document)
    assert not blockers
    rates = pricing.derive_model(normalized["entries"][0], "999999999999999999")["rates"]
    assert rates["input"] == 999999999999999999999999 * 999999999999999999
    document["entries"][0]["pricing"]["categories"]["input"]["price_cny"] = "000.1"
    normalized, blockers = pricing.normalize_document(json.dumps(document))
    assert not blockers
    assert normalized["entries"][0]["pricing"]["categories"]["input"]["price_cny"] == "0.100000"
    assert normalized["entries"][0]["checked_at"] == "2026-10-15T00:00:00Z"
    assert pricing.normalize_document(normalized) == (normalized, [])


@pytest.mark.parametrize(
    "document",
    [
        '{"schema_version":1,"schema_version":1}',
        '{"schema_version":NaN}',
        " " * 1_048_577,
        {**price_document(), "entries": price_document()["entries"] * 1001},
        {**price_document(), "entries": price_document()["entries"] * 2},
    ],
    ids=["duplicate-json-key", "non-finite", "over-1mib", "over-1000-entries", "duplicate-binding"],
)
def test_size_count_duplicate_keys_and_binding_rows_rejected(document):
    with pytest.raises(ValueError):
        pricing.normalize_document(document)


@pytest.mark.parametrize(
    "secret",
    [
        {"api_key": "hidden"},
        {"extra_headers": {"Authorization": "hidden"}},
        {"opaque": "sk-hidden"},
        {"source_url": "https://user:pass@fixture.invalid/price"},
        {"source_url": "https://fixture.invalid/price?api_key=hidden"},
    ],
)
def test_secrets_are_rejected_before_draft_storage(secret):
    document = price_document()
    document["entries"][0].update(secret)
    with pytest.raises(ValueError):
        pricing.normalize_document(document)


def test_unknown_conditions_and_missing_evidence_remain_private_draft_information():
    document = price_document()
    row = document["entries"][0]
    row["pricing"]["context_tiers"] = [{"up_to": 1000, "price_cny": "0.01"}]
    row["pricing"]["categories"]["reasoning"] = {"status": "unknown", "reason": "合同未明"}
    row["pricing"]["categories"]["cache_write"].pop("contract_evidence")
    row.pop("supplier_model")
    normalized, blockers = pricing.normalize_document(document)
    assert normalized["entries"][0]["pricing"]["context_tiers"] == row["pricing"]["context_tiers"]
    assert {item["path"] for item in blockers} >= {
        "entries[0].supplier_model",
        "entries[0].pricing.context_tiers",
        "entries[0].pricing.categories.cache_write",
        "entries[0].pricing.categories.reasoning",
    }
    with pytest.raises(ValueError):
        pricing.derive_model(normalized["entries"][0], "7")
    assert (
        pricing.cash_quote(normalized["entries"][0], started_at="2026-10-15T00:00:00Z")["price_cny"]
        is None
    )


def test_included_cycles_and_unknown_status_block_readiness():
    document = price_document()
    categories = document["entries"][0]["pricing"]["categories"]
    categories["output"] = {
        "status": "included",
        "included_in": "reasoning",
        "contract_evidence": "fixture",
    }
    _, blockers = pricing.normalize_document(document)
    assert any("循环" in item["reason"] for item in blockers)
    categories["output"] = {"status": "free"}
    assert pricing.normalize_document(document)[1]


@pytest.mark.parametrize(
    "mutation", ["gap", "overlap", "unknown_zone", "missing_category", "bad_boundary"]
)
def test_daily_bands_require_complete_supported_conditions(mutation):
    document = bands_document()
    tariff = document["entries"][0]["pricing"]
    if mutation == "gap":
        tariff["bands"][1]["end"] = "01:59"
    elif mutation == "overlap":
        tariff["bands"][1]["end"] = "02:01"
    elif mutation == "unknown_zone":
        tariff["timezone"] = "Asia/Tokyo"
    elif mutation == "missing_category":
        tariff["bands"][1]["categories"].pop("reasoning")
    else:
        tariff["bands"][1]["start"] = "24:00"
    assert pricing.normalize_document(document)[1]


def test_daily_bands_boundary_quotes_and_maximum_and_unknown_billing_basis():
    normalized, blockers = pricing.normalize_document(bands_document())
    assert not blockers
    row = {**normalized["entries"][0], "price_version": "bands-1"}
    before = pricing.cash_quote(row, started_at="2026-10-14T17:59:59Z")
    start = pricing.cash_quote(row, started_at="2026-10-14T18:00:00Z")
    end = pricing.cash_quote(row, started_at="2026-10-15T00:00:00Z")
    assert before["price_cny"]["rates_per_million"]["input"] == "0.123456"
    assert start["price_cny"]["rates_per_million"]["input"] == "0.010000"
    assert end["price_cny"]["rates_per_million"]["input"] == "0.123456"
    assert pricing.derive_model(row, "7")["rates"]["input"] == 864192
    row["billing_time_basis"] = "unknown"
    assert pricing.derive_model(row, "7")["rates"]["input"] == 864192
    assert pricing.cash_quote(row, started_at="2026-10-15T00:00:00Z")["price_cny"] is None


@pytest.mark.parametrize("basis", ["request_end", "provider_billed"])
def test_cash_needs_declared_billing_event_and_effective_version(basis):
    row = entry()
    row["billing_time_basis"] = basis
    assert pricing.cash_quote(row, started_at="2026-10-15T00:00:00Z")["cost_cny"] is None
    row["effective_until"] = "2026-10-15T01:00:00Z"
    kwargs = {
        "ended_at" if basis == "request_end" else "provider_billed_at": "2026-10-15T01:00:00Z"
    }
    assert pricing.cash_quote(row, started_at="2026-10-15T00:00:00Z", **kwargs)["price_cny"] is None


def test_known_zero_can_be_saved_but_not_sold_and_included_usage_is_not_double_charged():
    document = price_document()
    for row in document["entries"][0]["pricing"]["categories"].values():
        if row["status"] == "priced":
            row["price_cny"] = "0"
    normalized, blockers = pricing.normalize_document(document)
    assert not blockers
    with pytest.raises(ValueError, match="全零"):
        pricing.derive_model(normalized["entries"][0], "7")
    row = {**normalized["entries"][0], "price_version": "zero-1"}
    usage = dict.fromkeys(pricing.CATEGORIES, 0)
    usage["output"] = 5
    assert (
        pricing.cash_quote(row, started_at="2026-10-15T00:00:00Z", usage=usage)["cost_cny"] == "0"
    )
    usage["reasoning"] = 2
    assert (
        pricing.cash_quote(row, started_at="2026-10-15T00:00:00Z", usage=usage)["cost_cny"] is None
    )


@pytest.fixture
def catalog_binding(monkeypatch):
    from deeptutor.multi_user import model_access
    from deeptutor.services.llm import metrics
    from deeptutor.services.llm.config import LLMConfig

    config = LLMConfig(
        profile_id="p",
        model_id="m",
        provider_name="openai",
        binding="openai",
        model="gpt-4o-mini",
        api_key="fixture-key",
        base_url="https://api.openai.com/v1",
    )
    catalog = {
        "services": {
            "llm": {
                "profiles": [
                    {"id": "p", "provider_ref": {"connection_id": "c"}, "models": [{"id": "m"}]}
                ]
            }
        }
    }
    monkeypatch.setattr(metrics, "_catalog_binding", lambda p, m: config)
    monkeypatch.setattr(model_access, "admin_catalog", lambda: catalog)
    return config, catalog


def test_catalog_proofs_have_no_secrets_and_detect_wire_model_endpoint_connection_drift(
    catalog_binding,
):
    config, catalog = catalog_binding
    normalized, _ = pricing.normalize_document(price_document())
    proofs, blockers = pricing.bind_document(normalized)
    assert not blockers
    proof = proofs[pricing.binding_key("p", "m")]
    assert "fixture-key" not in json.dumps(proof)
    assert "api_key" not in json.dumps(proof) and "headers" not in json.dumps(proof)
    pricing.assert_binding(proof, config, wire_api="responses", body_model="gpt-4o-mini")
    config.api_key = "rotated-fixture-key"
    pricing.assert_binding(proof, config, wire_api="chat_completions")
    with pytest.raises(ValueError):
        pricing.assert_binding(proof, config, body_model="gpt-4o")
    frozen = {**proof, "wire_api": "chat", "meter_id": "openai_text_v1"}
    with pytest.raises(ValueError):
        pricing.assert_binding(frozen, config, wire_api="responses")
    config.effective_url = "https://other.invalid/v1"
    with pytest.raises(ValueError):
        pricing.assert_binding(proof, config)
    config.effective_url = config.base_url
    catalog["services"]["llm"]["profiles"][0]["provider_ref"]["connection_id"] = "changed"
    with pytest.raises(ValueError):
        pricing.assert_binding(proof, config)


def test_unmapped_model_and_same_id_new_supplier_model_stay_draft(catalog_binding):
    config, _ = catalog_binding
    normalized, _ = pricing.normalize_document(price_document())
    config.model = "gpt-4o"
    proofs, blockers = pricing.bind_document(normalized)
    assert not proofs and blockers


def test_missing_catalog_binding_is_draft_not_fake_zero(monkeypatch):
    from deeptutor.services.llm import metrics
    from deeptutor.services.plans.access import PlanAccessError

    def unavailable(*args):
        raise PlanAccessError("unmetered_path", "fixture unavailable")

    monkeypatch.setattr(metrics, "_catalog_binding", unavailable)
    normalized, _ = pricing.normalize_document(price_document())
    assert pricing.bind_document(normalized) == (
        {},
        [{"path": "entries[0]", "reason": "真实供应商/型号映射无法确认"}],
    )


def test_native_anthropic_and_compat_wire_identities(catalog_binding):
    config, _ = catalog_binding
    config.provider_name = config.binding = "anthropic"
    config.wire_api = "auto"
    config.api_format = "anthropic"
    proof = pricing.binding_proof(config, wire_api="anthropic")
    assert proof["allowed_wire_apis"] == ["anthropic"]
    config.provider_name = config.binding = "siliconflow"
    config.api_format = "openai_chat_completions"
    config.wire_api = "chat_completions"
    assert pricing.binding_proof(config, wire_api="chat")["allowed_wire_apis"] == ["chat"]
    config.effective_url = "file://fixture.invalid/model"
    with pytest.raises(ValueError):
        pricing.binding_proof(config)


def test_incomplete_or_bad_shape_categories_are_draft_and_nonfinite_is_rejected():
    document = price_document()
    document["entries"][0]["pricing"]["categories"]["input"].pop("price_cny")
    document["entries"][0]["pricing"]["categories"]["reasoning"]["status"] = ["unknown"]
    document["entries"][0]["billing_time_basis"] = {}
    assert pricing.normalize_document(document)[1]
    raw = json.dumps(price_document()).replace('"kind": "flat"', '"extra": 1e9999, "kind": "flat"')
    with pytest.raises(ValueError):
        pricing.normalize_document(raw)


def store_document():
    from deeptutor.services.llm.metrics import _catalog_binding

    document = price_document()
    document["entries"][0]["supplier_model"] = _catalog_binding("p", "m").model
    return document


def price_request(store, operation, document=None, *, save_as="ready"):
    state = store.pricing_state()
    request = {
        "base_price_version": state["latest_price_version"],
        "expected_revision": state["price_revision"],
        "document": json.dumps(document or store_document()),
    }
    preview = store.pricing_preview(request)
    return {
        **request,
        "operation_id": operation,
        "preview_digest": preview["preview_digest"],
        "save_as": save_as,
    }


def conversion_request(store, operation, value="7"):
    state = store.pricing_state()
    return {
        "operation_id": operation,
        "points_per_cny": value,
        "base_conversion_version": state["current_conversion_version"],
        "expected_revision": state["conversion_revision"],
    }


def template_payload(
    operation="native-template",
    *,
    input_price="0.123456",
    cache_price="0.010001",
    output_price="0.200000",
):
    return {
        "operation_id": operation,
        "kind": "plan",
        "enabled": True,
        "name": "原生CNY离线fixture",
        "level": 1,
        "duration_days": 14,
        "total_points": "10",
        "weekly_points": "10",
        "models": [
            {
                "profile_id": "p",
                "model_id": "m",
                "rates": {"input": input_price, "cache_read": cache_price, "output": output_price},
            }
        ],
    }


def activate(store, plan, operation="native-open", account="student"):
    return store.apply_action(
        "admin",
        {
            "operation_id": operation,
            "action": "activate",
            "account_id": account,
            "template_id": plan["template_id"],
            "version": plan["version"],
            "period_id": None,
            "expected_revision": None,
            "source_note": "离线fixture明确授权",
        },
    )


def test_price_and_conversion_share_authoritative_db_are_immutable_and_cash_needs_no_n(plan_store):
    from deeptutor.services.llm.metrics import _catalog_binding

    request = price_request(plan_store, "price-first")
    saved = plan_store.save_price_version("admin", request)
    state = plan_store.pricing_state()
    assert state["price_revision"] == 1 and state["conversion_revision"] == 0
    assert state["current_conversion_version"] is None
    assert (
        plan_store.cost_quote(
            _catalog_binding("p", "m"),
            wire_api="chat",
            at=datetime(2026, 10, 15, tzinfo=timezone.utc),
        )
        is None
    )
    envelope = plan_store.cost_quote(
        _catalog_binding("p", "m"),
        wire_api="chat",
        at=datetime.fromtimestamp(plan_store.clock(), timezone.utc),
    )
    quoted = pricing.cash_quote(
        envelope["entry"],
        started_at=envelope["started_at"],
        usage=meter_usage(input=3, cache_read=1, output=5),
    )
    assert quoted["cost_cny"] == "0.000001380369"
    assert envelope["price_version"] == saved["version"]
    conversion = plan_store.save_conversion(
        "admin", conversion_request(plan_store, "conversion-first")
    )
    assert plan_store.pricing_state()["price_revision"] == 1
    for table in ("price_versions", "conversion_versions"):
        for statement in (f"UPDATE {table} SET body='{{}}'", f"DELETE FROM {table}"):
            with pytest.raises(PlanAccessError) as caught:
                with plan_store._transaction() as db:
                    db.execute(statement)
            assert caught.value.code == "ledger_unavailable"
    assert plan_store.pricing_state()["conversion_versions"] == [conversion]
    assert plan_store.pricing_state()["price_versions"] == [saved]


def test_both_saved_operations_repeat_before_new_heads_and_unavailable_catalog(
    plan_store, monkeypatch
):
    from deeptutor.services.llm import metrics

    price_payload = price_request(plan_store, "lost-price-response")
    first = plan_store.save_price_version("admin", price_payload)
    conversion_payload = conversion_request(plan_store, "lost-conversion-response")
    original_n = plan_store.save_conversion("admin", conversion_payload)
    changed = store_document()
    changed["entries"][0]["pricing"]["categories"]["input"]["price_cny"] = "0.234567"
    plan_store.save_price_version("admin", price_request(plan_store, "new-price", changed))
    plan_store.save_conversion("admin", conversion_request(plan_store, "new-conversion", "9"))
    before = plan_store.pricing_state()

    def unavailable(*args):
        raise PlanAccessError("unmetered_path", "fixture目录已下线")

    monkeypatch.setattr(metrics, "_catalog_binding", unavailable)
    assert plan_store.save_price_version("admin", price_payload) == first
    assert plan_store.save_conversion("admin", conversion_payload) == original_n
    assert plan_store.pricing_state() == before
    for actor, request in (
        ("other-admin", price_payload),
        ("admin", {**price_payload, "document": json.dumps(changed)}),
    ):
        with pytest.raises(PlanAccessError) as conflict:
            plan_store.save_price_version(actor, request)
        assert conflict.value.code == "operation_conflict"
    with pytest.raises(PlanAccessError) as conflict:
        plan_store.save_conversion(
            "admin", {**conversion_payload, "operation_id": price_payload["operation_id"]}
        )
    assert conflict.value.code == "operation_conflict"


@pytest.mark.parametrize("kind", ["price", "conversion"])
def test_independent_cas_allows_only_one_concurrent_version(plan_store, kind):
    barrier = Barrier(2)
    payload = (
        price_request(plan_store, "cas")
        if kind == "price"
        else conversion_request(plan_store, "cas")
    )

    def save(index):
        barrier.wait(timeout=5)
        try:
            method = (
                plan_store.save_price_version if kind == "price" else plan_store.save_conversion
            )
            return method("admin", {**payload, "operation_id": f"cas-{index}"})["revision"]
        except PlanAccessError as error:
            return error.code

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(save, range(2)))
    assert sorted(map(str, results)) == ["1", "pricing_conflict"]
    state = plan_store.pricing_state()
    assert state["price_revision" if kind == "price" else "conversion_revision"] == 1
    assert state["conversion_revision" if kind == "price" else "price_revision"] == 0


@pytest.mark.parametrize("kind", ["price", "conversion"])
def test_version_and_operation_result_roll_back_together(plan_store, kind):
    request = (
        price_request(plan_store, "transaction")
        if kind == "price"
        else conversion_request(plan_store, "transaction")
    )
    with sqlite3.connect(plan_store.path) as db:
        db.execute(
            "CREATE TRIGGER reject_fixture_operation BEFORE INSERT ON operations BEGIN SELECT RAISE(ABORT, 'fixture operation write failed'); END"
        )
    with pytest.raises(PlanAccessError) as caught:
        method = plan_store.save_price_version if kind == "price" else plan_store.save_conversion
        method("admin", request)
    assert caught.value.code == "ledger_unavailable"
    state = plan_store.pricing_state()
    assert state["price_revision"] == state["conversion_revision"] == 0
    assert plan_store.operation("transaction", "admin", is_admin=True)["status"] == "unknown"


def test_draft_does_not_replace_ready_and_zero_source_cannot_publish_paid_model(plan_store):
    ready = plan_store.save_price_version("admin", price_request(plan_store, "ready"))
    unknown = store_document()
    unknown["entries"][0]["pricing"]["categories"]["cache_write"] = {
        "status": "unknown",
        "reason": "fixture未公布",
    }
    request = price_request(plan_store, "draft", unknown, save_as="draft")
    draft = plan_store.save_price_version("admin", request)
    state = plan_store.pricing_state()
    assert draft["status"] == "draft" and draft["blockers"]
    assert (
        state["current_price_version"] == ready["version"]
        and state["latest_price_version"] == draft["version"]
    )
    assert state["price_revision"] == 2
    with pytest.raises(PlanAccessError) as rejected:
        plan_store.save_price_version(
            "admin",
            {
                **request,
                "operation_id": "bad-ready",
                "save_as": "ready",
                "base_price_version": draft["version"],
                "expected_revision": 2,
            },
        )
    assert rejected.value.code in {"pricing_conflict", "pricing_unavailable"}
    zero = store_document()
    for row in zero["entries"][0]["pricing"]["categories"].values():
        if row["status"] == "priced":
            row["price_cny"] = "0"
    saved_zero = plan_store.save_price_version("admin", price_request(plan_store, "zero", zero))
    conversion = plan_store.save_conversion("admin", conversion_request(plan_store, "conversion"))
    preview = plan_store.rates_preview(
        {
            "price_version": saved_zero["version"],
            "conversion_version": conversion["version"],
            "expected_price_revision": 3,
            "expected_conversion_revision": 1,
            "models": [{"profile_id": "p", "model_id": "m"}],
        }
    )
    assert saved_zero["status"] == "ready" and preview["blockers"] and preview["models"] == []
    assert plan_store.templates() == []


def test_saved_native_prices_derive_once_round10_and_private_provenance_stays_out_of_student(
    plan_store,
):
    payload = make_priced_payload(plan_store, "admin", template_payload(), points_per_cny="7")
    assert set(payload["models"][0]) == {"profile_id", "model_id"}
    saved = plan_store.save_template("admin", payload)
    public = activate(plan_store, saved)["snapshot"]
    rate = plan_store.model_rate("student", "p", "m")
    assert (rate["rates"]["input"], rate["rates"]["cache_read"], rate["rates"]["output"]) == (
        864192,
        70007,
        1400000,
    )
    identity = BillingIdentity("student", "price-attempt", "price-attempt", "offline_fixture")
    attempt = plan_store.reserve_attempt(identity, "p", "m", 10, "openai_text_v1", wire_api="chat")
    plan_store.mark_sent(attempt["attempt_id"], attempt["fence"])
    usage = meter_usage(input=3, cache_read=1, output=5)
    evidence = {
        "reliable": True,
        "source": "provider_raw_usage",
        "meter_id": "openai_text_v1",
        "wire_api": "chat",
        "provider_request_id": "fixture-call",
        "provider_response_id": None,
    }
    receipt = plan_store.save_server_receipt(
        attempt["attempt_id"], attempt["fence"], usage, evidence
    )
    settled = plan_store.settle(attempt["attempt_id"], attempt["fence"], usage, {"reliable": True})
    assert settled["consumed_units"] == 10
    assert set(attempt["snapshot"]) == {"period_id", "week_index", "entitlement_revision"}
    assert receipt["rate_proof"]
    serialized = json.dumps(public)
    for forbidden in (
        "price_version",
        "conversion_version",
        "points_per_cny",
        "source_url",
        "binding_proof",
        "endpoint_fingerprint",
        "price_cny",
    ):
        assert forbidden not in serialized
    assert set(public["plan"]["models"][0]) == {"profile_id", "model_id", "label", "rates_units"}
    with pytest.raises(PlanAccessError) as denied:
        plan_store.operation(payload["operation_id"], "student")
    assert denied.value.code == "operation_forbidden"


def test_new_price_and_n_do_not_reprice_existing_period_attempt_or_receipt(plan_store):
    payload = make_priced_payload(plan_store, "admin", template_payload(), points_per_cny="7")
    saved = plan_store.save_template("admin", payload)
    activate(plan_store, saved)
    identity = BillingIdentity("student", "old-attempt", "old-attempt", "offline_fixture")
    old = plan_store.reserve_attempt(identity, "p", "m", 10, "openai_text_v1", wire_api="chat")
    plan_store.mark_sent(old["attempt_id"], old["fence"])
    usage = meter_usage(input=3, cache_read=1, output=5)
    evidence = {
        "reliable": True,
        "source": "provider_raw_usage",
        "meter_id": "openai_text_v1",
        "wire_api": "chat",
        "provider_request_id": None,
        "provider_response_id": "original",
    }
    receipt = plan_store.save_server_receipt(old["attempt_id"], old["fence"], usage, evidence)
    before = plan_store.snapshot("student")
    changed = make_priced_payload(
        plan_store, "admin", template_payload("next-template", input_price="2"), points_per_cny="9"
    )
    plan_store.save_template("admin", changed)
    assert plan_store.snapshot("student") == before
    assert plan_store.model_rate("student", "p", "m")["rates"] == old["rate"]["rates"]
    assert (
        plan_store.save_server_receipt(old["attempt_id"], old["fence"], usage, evidence) == receipt
    )
    settled = plan_store.settle(old["attempt_id"], old["fence"], usage, {"reliable": True})
    assert settled["consumed_units"] == 10 and settled["rate"] == old["rate"]
    new = plan_store.reserve_attempt(
        BillingIdentity("student", "old-period-new-call", "next", "offline_fixture"),
        "p",
        "m",
        10,
        "openai_text_v1",
        wire_api="chat",
    )
    assert new["rate"]["provenance"] == old["rate"]["provenance"]
    with pytest.raises(PlanAccessError) as stale:
        activate(plan_store, saved, "stale-open", "another-student")
    assert stale.value.code == "pricing_conflict"


def test_catalog_drift_between_preview_and_save_cannot_write_version(
    plan_store, offline_price_catalog
):
    configs, _ = offline_price_catalog
    request = price_request(plan_store, "stale-catalog-preview")
    configs["default"].model = "gpt-4o-2024-08-06"
    with pytest.raises(PlanAccessError) as drift:
        plan_store.save_price_version("admin", request)
    assert drift.value.code == "pricing_conflict"
    assert plan_store.pricing_state()["price_versions"] == []
    assert (
        plan_store.operation("stale-catalog-preview", "admin", is_admin=True)["status"] == "unknown"
    )


def test_large_derived_rate_round_trips_sqlite_and_public_string_exactly(plan_store):
    payload = make_priced_payload(
        plan_store,
        "admin",
        template_payload(input_price="999999999999999999.999999"),
        points_per_cny="999999999999999999",
    )
    saved = plan_store.save_template("admin", payload)
    expected = str(999999999999999999999999 * 999999999999999999)
    assert saved["models"][0]["rates_units"]["input"] == expected
    assert plan_store.templates()[0]["models"][0]["rates_units"]["input"] == expected
    public = activate(plan_store, saved)["snapshot"]
    assert public["plan"]["models"][0]["rates_units"]["input"] == expected


def test_preview_mapping_difference_reports_endpoint_proof_drift_as_model_identity(
    plan_store, offline_price_catalog
):
    configs, _ = offline_price_catalog
    document = store_document()
    first_request = price_request(plan_store, "mapping-base", document)
    first_preview = plan_store.pricing_preview(first_request)
    identity = {"profile_id": "p", "model_id": "m"}
    assert first_preview["differences"] == {
        "added": [identity],
        "missing": [],
        "changed": [],
        "mapping_changed": [],
    }
    plan_store.save_price_version("admin", first_request)
    configs["default"].effective_url = configs["default"].base_url = (
        "https://changed-endpoint.invalid/v1"
    )
    state = plan_store.pricing_state()
    preview = plan_store.pricing_preview(
        {
            "base_price_version": state["latest_price_version"],
            "expected_revision": state["price_revision"],
            "document": json.dumps(document),
        }
    )
    assert preview["differences"] == {
        "added": [],
        "missing": [],
        "changed": [],
        "mapping_changed": [identity],
    }


@pytest.mark.parametrize("source_time", ["expired", "future"])
def test_outside_source_validity_cannot_create_template_activate_or_upgrade(
    plan_store, template, source_time
):
    base = template(operation="valid-base", total="10", weekly="10")
    activate(plan_store, base)
    higher = template(operation="valid-higher", level=2, total="20", weekly="20")
    now = datetime.fromtimestamp(plan_store.clock(), timezone.utc)
    document = store_document()
    if source_time == "expired":
        document["entries"][0]["effective_from"] = (now - timedelta(days=1)).isoformat()
        document["entries"][0]["effective_until"] = now.isoformat()
    else:
        document["entries"][0]["effective_from"] = (now + timedelta(seconds=1)).isoformat()
    price = plan_store.save_price_version(
        "admin", price_request(plan_store, f"{source_time}-price", document)
    )
    state = plan_store.pricing_state()
    reference = {
        "price_version": price["version"],
        "conversion_version": state["current_conversion_version"],
        "expected_price_revision": state["price_revision"],
        "expected_conversion_revision": state["conversion_revision"],
    }
    identities = [{"profile_id": "p", "model_id": "m"}]
    preview = plan_store.rates_preview({**reference, "models": identities})
    assert price["status"] == "ready" and preview["models"] == [] and preview["blockers"]
    invalid = {
        **template_payload(f"{source_time}-template"),
        "models": identities,
        "pricing_ref": {**reference, "rate_preview_digest": preview["rate_preview_digest"]},
    }
    with pytest.raises(PlanAccessError) as create:
        plan_store.save_template("admin", invalid)
    assert create.value.code == "pricing_unavailable"
    before = plan_store.snapshot("student")
    with pytest.raises(PlanAccessError):
        activate(plan_store, higher, f"{source_time}-new-open", "another-student")
    with pytest.raises(PlanAccessError):
        plan_store.apply_action(
            "admin",
            {
                "operation_id": f"{source_time}-upgrade",
                "action": "upgrade",
                "account_id": "student",
                "template_id": higher["template_id"],
                "version": higher["version"],
                "period_id": before["period_id"],
                "expected_revision": before["entitlement_revision"],
                "source_note": "离线fixture拒绝失效来源",
            },
        )
    assert plan_store.snapshot("student") == before


def test_existing_period_new_attempt_keeps_frozen_r_and_n_after_source_expiry(plan_store, clock):
    now = datetime.fromtimestamp(clock[0], timezone.utc)
    document = store_document()
    document["entries"][0]["effective_from"] = (now - timedelta(seconds=1)).isoformat()
    document["entries"][0]["effective_until"] = (now + timedelta(seconds=1)).isoformat()
    price = plan_store.save_price_version(
        "admin", price_request(plan_store, "expiring-price", document)
    )
    conversion = plan_store.save_conversion(
        "admin", conversion_request(plan_store, "frozen-seven", "7")
    )
    reference = {
        "price_version": price["version"],
        "conversion_version": conversion["version"],
        "expected_price_revision": price["revision"],
        "expected_conversion_revision": conversion["revision"],
    }
    identities = [{"profile_id": "p", "model_id": "m"}]
    preview = plan_store.rates_preview({**reference, "models": identities})
    assert not preview["blockers"]
    saved = plan_store.save_template(
        "admin",
        {
            **template_payload("expiring-template"),
            "models": identities,
            "pricing_ref": {**reference, "rate_preview_digest": preview["rate_preview_digest"]},
        },
    )
    activate(plan_store, saved)
    original = plan_store.model_rate("student", "p", "m")
    clock[0] += 1
    plan_store.save_conversion("admin", conversion_request(plan_store, "new-nine", "9"))
    attempt = plan_store.reserve_attempt(
        BillingIdentity("student", "after-price-expiry", "next-call", "offline_fixture"),
        "p",
        "m",
        10,
        "openai_text_v1",
        wire_api="chat",
    )
    assert attempt["rate"]["rates"] == original["rates"]
    assert attempt["rate"]["provenance"] == original["provenance"]
    assert attempt["rate"]["provenance"]["points_per_cny"] == "7"
    assert attempt["rate"]["provenance"]["price_version"] == price["version"]
