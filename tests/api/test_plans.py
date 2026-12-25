"""隔离 ASGI + 真实 SQLite；不调用远程 provider，不代表03在线签收。"""

import asyncio
from copy import deepcopy
import json
from pathlib import Path
import sys
from types import SimpleNamespace

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
import pytest

from deeptutor.api.routers import auth, dashboard, plans
from deeptutor.multi_user.context import reset_current_user, set_current_user
from deeptutor.multi_user.models import CurrentUser, UserScope
from deeptutor.services.plans.access import BillingIdentity, PlanAccessError
from deeptutor.services.plans.store import PlanStore


@pytest.fixture
def api(tmp_path, monkeypatch):
    from deeptutor.services.llm import metrics
    from deeptutor.services.llm.config import LLMConfig
    from tests.services.plans.conftest import install_price_catalog, make_priced_payload

    clock = [1800000000.0]
    store = PlanStore(tmp_path / "plans.sqlite3", clock=lambda: clock[0])
    actor = ["admin"]
    catalog_valid = [True]
    monkeypatch.setattr(auth, "AUTH_ENABLED", True)
    monkeypatch.setattr(plans, "get_plan_store", lambda: store)
    monkeypatch.setattr("deeptutor.services.plans.store.get_plan_store", lambda: store)
    monkeypatch.setattr(
        plans,
        "get_user_by_id",
        lambda account: (account, {"id": account, "role": "user", "disabled": False}),
    )
    monkeypatch.setattr(
        plans,
        "list_user_info",
        lambda: [{"id": "student", "username": "student", "role": "user", "disabled": False}],
    )
    monkeypatch.setattr(plans, "admin_catalog", lambda: {})
    monkeypatch.setattr(plans, "list_llm_options", lambda _: {"options": []})
    install_price_catalog(
        monkeypatch,
        {
            "default": LLMConfig(
                profile_id="p",
                model_id="m",
                model="gpt-4o-2024-08-06",
                api_key="offline-fixture-key",
                provider_name="openai",
                binding="openai",
                base_url="https://api.openai.com/v1",
            )
        },
    )
    original_template = template
    source = make_priced_payload(store, "admin", original_template())

    def source_template(operation="save", **changes):
        body = original_template(operation, **changes)
        if body["kind"] == "plan":
            body["models"] = [
                {k: row[k] for k in ("profile_id", "model_id")} for row in body["models"]
            ]
            body["pricing_ref"] = deepcopy(source["pricing_ref"])
        return body

    monkeypatch.setattr(sys.modules[__name__], "template", source_template)
    real_meter = metrics.validate_plan_meter

    def meter(*args, **kwargs):
        if not catalog_valid[0]:
            raise PlanAccessError("meter_unavailable", "Unverified wire meter")
        return real_meter(*args, **kwargs)

    monkeypatch.setattr(metrics, "validate_plan_meter", meter)

    async def authenticate():
        role = "admin" if actor[0] == "admin" else "user"
        user = CurrentUser(
            actor[0],
            actor[0],
            role,
            UserScope(
                kind="admin" if role == "admin" else "user",
                user_id=actor[0],
                root=tmp_path / actor[0],
            ),
        )
        token = set_current_user(user)
        try:
            yield SimpleNamespace(role=role)
        finally:
            reset_current_user(token)

    app = FastAPI()
    app.dependency_overrides[auth.require_auth] = authenticate
    app.include_router(plans.router, prefix="/plans")
    app.include_router(
        dashboard.router, prefix="/dashboard", dependencies=[Depends(auth.require_auth)]
    )
    with TestClient(app) as client:
        yield client, store, actor, clock, catalog_valid


def template(operation="save", **changes):
    return {
        "operation_id": operation,
        "kind": "plan",
        "name": "离线套餐",
        "enabled": True,
        "level": 1,
        "total_points": "9007199254740993.000001",
        "weekly_points": "10.000001",
        "duration_days": 8,
        "models": [
            {
                "profile_id": "p",
                "model_id": "m",
                "meter_id": "offline_fixture",
                "rates": {
                    "input": "1",
                    "output": "2",
                    "cache_read": "0",
                    "cache_write": "0",
                    "reasoning": "0",
                },
            }
        ],
        **changes,
    }


def test_manual_suggestions_requires_id_and_replays_saved_api_receipt(api, monkeypatch):
    from deeptutor.services import suggestions

    client, store, actor, clock, valid = api
    actor[0] = "student"
    calls = []

    async def generate(_running=None):
        calls.append(1)
        return suggestions.SuggestionSet(
            (suggestions.Suggestion("保存的建议", "问题"),), "zh", 123, "material"
        )

    monkeypatch.setattr(suggestions, "_refresh_suggestions_impl", generate)
    assert client.post("/dashboard/suggestions/refresh", json={}).status_code == 422
    assert (
        client.post("/dashboard/suggestions/refresh", json={"operation_id": 4}).status_code == 422
    )
    assert (
        client.post(
            "/dashboard/suggestions/refresh",
            json={"operation_id": "suggestion-id", "model": "private"},
        ).status_code
        == 422
    )
    body = {"operation_id": "suggestion-id"}
    first = client.post("/dashboard/suggestions/refresh", json=body)
    assert first.status_code == 200 and first.json()["operation_id"] == "suggestion-id"
    assert client.post("/dashboard/suggestions/refresh", json=body).json() == first.json()
    result = client.get("/plans/operations/suggestion-id").json()
    assert (
        result["status"] == "complete"
        and result["result"]["suggestions"] == first.json()["suggestions"]
    )
    assert calls == [1]


def action(saved, operation="activate", **changes):
    return {
        "operation_id": operation,
        "action": "activate",
        "account_id": "student",
        "template_id": saved["template_id"],
        "version": saved["version"],
        "source_note": "隔离测试批准记录",
        **changes,
    }


def test_all_management_operations_replay_exact_result_before_later_state_checks(api):
    client, store, actor, clock, valid = api
    body = template()
    saved = client.post("/plans/templates", json=body).json()
    assert saved["total_units"] == "9007199254740993000001"
    assert saved["models"][0]["rates_units"]["output"] == "2000000"
    opened = client.post("/plans/actions", json=action(saved)).json()
    old = opened["snapshot"]
    upgraded_body = template(
        "upgrade-template", level=2, total_points="9007199254740994", weekly_points="20"
    )
    upgrade = client.post("/plans/templates", json=upgraded_body).json()
    upgrade_request = action(
        upgrade,
        "upgrade",
        action="upgrade",
        period_id=old["period_id"],
        expected_revision=old["entitlement_revision"],
    )
    upgraded = client.post("/plans/actions", json=upgrade_request).json()
    assert upgraded["delta_units"] == "999999"
    assert upgraded["snapshot"]["expires_at"] == old["expires_at"]
    package_body = template(
        "package",
        kind="addon",
        level=None,
        total_points=None,
        weekly_points=None,
        duration_days=None,
        models=[],
        grant_points="2",
    )
    package = client.post("/plans/templates", json=package_body).json()
    current = upgraded["snapshot"]
    add_request = action(
        package,
        "add",
        action="addon",
        period_id=current["period_id"],
        expected_revision=current["entitlement_revision"],
    )
    added = client.post("/plans/actions", json=add_request).json()
    clock[0] += 20 * 86400
    valid[0] = False
    for request, result, endpoint in [
        (body, saved, "templates"),
        (action(saved), opened, "actions"),
        (upgrade_request, upgraded, "actions"),
        (add_request, added, "actions"),
    ]:
        replay = client.post(f"/plans/{endpoint}", json=request)
        assert replay.status_code == 200, replay.text
        assert replay.json() == result
    conflict = client.post("/plans/actions", json={**add_request, "source_note": "altered"})
    assert conflict.status_code == 409
    assert len(store.snapshot("student")["addons"]) == 1


def test_student_snapshot_and_original_operation_queries_never_expose_other_owner(api):
    client, store, actor, *_ = api
    saved = client.post("/plans/templates", json=template()).json()
    client.post("/plans/actions", json=action(saved))
    identity = BillingIdentity("student", "my-run", "execution", "offline_fixture")
    store.begin_execution(identity, {"content": "retained"})
    store.update_execution(
        identity, partial_result={"edited_text": "unfinished", "unfinished": True}
    )
    actor[0] = "student"
    snapshot = client.get("/plans/me")
    assert snapshot.status_code == 200
    assert snapshot.json()["base"]["issued_units"] == "9007199254740993000001"
    assert "source_note" not in snapshot.text
    assert client.get("/plans/admin").status_code == 403
    assert client.post("/plans/templates", json=template("denied")).status_code == 403
    assert client.post("/plans/actions", json=action(saved, "denied")).status_code == 403
    own = client.get("/plans/operations/my-run").json()
    assert own["status"] == "unknown"
    assert own["partial_result"]["edited_text"] == "unfinished"
    assert client.get("/plans/operations/save").status_code == 403
    actor[0] = "other"
    assert client.get("/plans/operations/my-run").status_code == 403
    assert client.get("/plans/operations/my-run/settlement").status_code == 403
    assert client.get("/plans/me").json()["status"] == "none"


@pytest.mark.parametrize(
    "change",
    [
        {"total_points": 1.5},
        {"weekly_points": "1e6"},
        {"hidden_kwargs": {"temperature": 0}},
        {"level": True},
    ],
)
def test_strict_inputs_reject_precision_loss_and_hidden_configuration_before_save(api, change):
    client, store, *_ = api
    assert client.post("/plans/templates", json=template(**change)).status_code == 422
    assert store.templates() == []


def test_stale_entitlement_cas_and_unverified_meter_make_no_new_grant(api):
    client, store, actor, clock, valid = api
    valid[0] = False
    assert client.post("/plans/templates", json=template()).status_code == 403
    assert store.templates() == []
    valid[0] = True
    saved = client.post("/plans/templates", json=template()).json()
    client.post("/plans/actions", json=action(saved))
    before = store.snapshot("student")
    denied = client.post(
        "/plans/actions",
        json=action(
            saved, "stale", action="upgrade", period_id=before["period_id"], expected_revision=0
        ),
    )
    assert denied.status_code == 409
    assert store.snapshot("student") == before


@pytest.mark.parametrize("kind", ["plan", "addon"])
@pytest.mark.parametrize("price", [None, "0.00", "9007199254740993.99"])
def test_template_api_fixed_cny_optional_exact_cash_and_replay(api, kind, price):
    client, store, *_ = api
    body = template(price=price)
    if kind == "addon":
        body.update(
            kind=kind,
            level=None,
            total_points=None,
            weekly_points=None,
            duration_days=None,
            models=[],
            pricing_ref=None,
            grant_points="2",
        )
    first = client.post("/plans/templates", json=body)
    assert first.status_code == 200, first.text
    assert first.json()["price"] == price and first.json()["currency"] == "CNY"
    assert client.post("/plans/templates", json=body).json() == first.json()
    changed = client.post("/plans/templates", json={**body, "price": "1.01"})
    assert changed.status_code == 409
    detail = changed.json()["detail"]
    assert detail["error_code"] == detail["code"] == "operation_conflict"
    assert isinstance(detail["message"], str)
    assert len(store.templates()) == 1


@pytest.mark.parametrize(
    "change",
    [
        {"currency": "USD"},
        {"currency": "cny"},
        {"currency": None},
        {"price": 0},
        {"price": 0.01},
        {"price": True},
        {"price": "-1"},
        {"price": "1.001"},
        {"price": "1e2"},
        {"price": "NaN"},
        {"price": "Infinity"},
        {"price": " 1"},
        {"price": "1\n"},
        {"price": "１"},
    ],
)
def test_template_api_rejects_invalid_cash_before_any_save(api, change):
    client, store, *_ = api
    assert client.post("/plans/templates", json=template(**change)).status_code == 422
    assert store.templates() == []
    assert client.get("/plans/operations/save").json()["status"] == "unknown"


def test_plan_router_error_alias_preserves_code_message_and_http_status(api, monkeypatch):
    client, store, actor, clock, valid = api
    valid[0] = False
    denied = client.post("/plans/templates", json=template())
    assert denied.status_code == 403
    assert denied.json()["detail"] == {
        "code": "pricing_unavailable",
        "error_code": "pricing_unavailable",
        "message": "The saved price or reliable meter is unavailable",
    }
    monkeypatch.setattr(plans, "get_user_by_id", lambda _: None)
    account = client.post(
        "/plans/preview",
        json={
            "action": "activate",
            "account_id": "missing",
            "template_id": "missing",
            "version": 1,
        },
    )
    assert account.status_code == 422
    assert (
        account.json()["detail"]["error_code"]
        == account.json()["detail"]["code"]
        == "account_unavailable"
    )
    assert store.templates() == []


@pytest.fixture
def receipt_case(api, monkeypatch):
    from deeptutor.services.llm import metrics
    from deeptutor.services.llm.config import LLMConfig
    from deeptutor.services.plans.access import billing_scope

    client, store, actor, clock, _ = api
    config = LLMConfig(
        model="gpt-4o-2024-08-06",
        api_key="offline-secret-sentinel",
        base_url="https://api.openai.com/v1",
        binding="openai",
        provider_name="openai",
        profile_id="p",
        model_id="m",
    )
    monkeypatch.setattr(metrics, "_catalog_binding", lambda *_: config)
    monkeypatch.setattr(
        "deeptutor.multi_user.identity.get_user_by_id",
        lambda account: (None, {"id": account, "role": "user", "disabled": False}),
    )
    saved = client.post(
        "/plans/templates",
        json=template(
            total_points="10",
            weekly_points="10",
            models=[
                {
                    "profile_id": "p",
                    "model_id": "m",
                    "meter_id": "openai_text_v1",
                    "rates": {
                        "input": "1",
                        "output": "2",
                        "cache_read": "0",
                        "cache_write": "0",
                        "reasoning": "0",
                    },
                }
            ],
        ),
    ).json()
    client.post("/plans/actions", json=action(saved))
    identity = BillingIdentity(
        "student", "receipt-operation", "receipt-execution", "offline_fixture"
    )
    store.begin_execution(identity, {"fixture": "server-receipt"})
    response = SimpleNamespace(
        model=config.model,
        id="offline-response-id",
        _request_id="offline-request-id",
        usage={
            "prompt_tokens": 100,
            "completion_tokens": 10,
            "total_tokens": 110,
            "prompt_tokens_details": {"cached_tokens": 20},
            "completion_tokens_details": {"reasoning_tokens": 0},
        },
        choices=[SimpleNamespace(message=SimpleNamespace(content="保留的失败正文"))],
        private_headers={"api_key": config.api_key, "url": "https://private.invalid/sentinel"},
    )
    outgoing = []

    def send():
        async def create(**body):
            outgoing.append(body)
            return response

        async def run():
            with billing_scope(identity):
                return await metrics.plan_physical_call(
                    create,
                    config=config,
                    kind="chat",
                    endpoint=config.base_url,
                    body={"model": config.model, "max_tokens": 50},
                )

        return asyncio.run(run())

    def restart():
        restarted = PlanStore(store.path, clock=lambda: clock[0])
        monkeypatch.setattr(plans, "get_plan_store", lambda: restarted)
        monkeypatch.setattr("deeptutor.services.plans.store.get_plan_store", lambda: restarted)
        return restarted

    return SimpleNamespace(
        client=client,
        store=store,
        actor=actor,
        clock=clock,
        saved=saved,
        identity=identity,
        response=response,
        outgoing=outgoing,
        send=send,
        restart=restart,
    )


@pytest.mark.parametrize(
    "elapsed,zero_usage,pending_failure",
    [
        (0, False, False),
        (0, False, True),
        (7 * 86400 + 1, False, False),
        (8 * 86400, False, False),
        (8 * 86400, True, False),
    ],
)
def test_admin_reconciles_committed_receipt_after_sql_failure_and_restart_without_resend(
    receipt_case,
    elapsed,
    zero_usage,
    pending_failure,
):
    case = receipt_case
    if zero_usage:
        case.response.usage.update(
            prompt_tokens=0,
            completion_tokens=0,
            total_tokens=0,
            prompt_tokens_details={"cached_tokens": 0},
        )
        del case.response.id, case.response._request_id
    with case.store._transaction() as db:
        db.execute("""CREATE TRIGGER fail_settlement BEFORE UPDATE ON attempts
            WHEN json_extract(NEW.body, '$.status')='settled'
            BEGIN SELECT RAISE(ABORT, 'offline settlement failure'); END""")
        if pending_failure:
            db.execute("""CREATE TRIGGER fail_pending BEFORE UPDATE ON attempts
                WHEN json_extract(NEW.body, '$.status')='pending_reconciliation'
                BEGIN SELECT RAISE(ABORT, 'offline pending failure'); END""")
    with pytest.raises(PlanAccessError) as captured:
        case.send()
    assert (
        captured.value.code == "ledger_unavailable"
        and captured.value.partial_text == "保留的失败正文"
    )
    assert "offline settlement failure" in str(captured.value.__cause__)
    if pending_failure:
        assert "offline pending failure" in str(captured.value.reconciliation_error.__cause__)
    with case.store._transaction() as db:
        receipt = dict(db.execute("SELECT * FROM attempt_receipts").fetchone())
        original_attempt = json.loads(db.execute("SELECT body FROM attempts").fetchone()[0])
    body = json.loads(receipt["body"])
    assert body["account_id"] == "student" and body["operation_id"] == case.identity.operation_id
    assert body["wire_api"] == "chat" and body["fence"] == original_attempt["fence"]
    assert body["evidence"]["provider_request_id"] == (None if zero_usage else "offline-request-id")
    assert body["evidence"]["provider_response_id"] == (
        None if zero_usage else "offline-response-id"
    )
    assert all(
        secret not in receipt["body"]
        for secret in ("保留的失败正文", "offline-secret-sentinel", "private.invalid", "headers")
    )
    assert int(case.store.settlement(case.identity.operation_id, "student")["held_units"]) > 0
    case.store.update_execution(case.identity, partial_result={"text": "保留的失败正文"})
    case.store.finish_execution(case.identity, "failed")
    case.clock[0] += elapsed
    restarted = case.restart()
    with restarted._transaction() as db:
        db.execute("DROP TRIGGER fail_settlement")
    new_period = None
    if elapsed >= 8 * 86400:
        new_period = case.client.post("/plans/actions", json=action(case.saved, "renew")).json()[
            "snapshot"
        ]
    result = case.client.post(f"/plans/operations/{case.identity.operation_id}/reconcile")
    assert result.status_code == 200, result.text
    assert result.json()["state"] == "settled" and result.json()["held_units"] == "0"
    assert result.json()["consumed_units"] == ("0" if zero_usage else "100")
    assert (
        case.client.post(
            f"/plans/operations/{case.identity.operation_id}/reconcile", json={}
        ).json()
        == result.json()
    )
    assert len(case.outgoing) == 1
    with restarted._transaction() as db:
        audit = [json.loads(row[0]) for row in db.execute("SELECT body FROM reconciliation_audit")]
        settled = json.loads(db.execute("SELECT body FROM attempts").fetchone()[0])
        old_period = json.loads(
            db.execute(
                "SELECT body FROM periods WHERE id=?", (original_attempt["snapshot"]["period_id"],)
            ).fetchone()[0]
        )
    assert (
        len(audit) == 1
        and audit[0]["actor"] == "admin"
        and audit[0]["receipt_proof"] == receipt["proof"]
    )
    assert (
        settled["snapshot"] == original_attempt["snapshot"]
        and settled["rate"] == original_attempt["rate"]
    )
    assert old_period["weeks"]["0"]["consumed_units"] == (0 if zero_usage else 100)
    if new_period:
        assert restarted.snapshot("student") == new_period
        assert old_period["base"]["expired_units"] == 10_000_000 - (0 if zero_usage else 100)
    elif elapsed:
        assert restarted.snapshot("student")["week"]["consumed_units"] == "0"
    assert restarted.get_execution(case.identity.operation_id, "student")["partial_result"] == {
        "text": "保留的失败正文"
    }


def test_reconcile_requires_admin_no_client_evidence_and_missing_receipt_keeps_hold(receipt_case):
    case = receipt_case
    case.response.usage = None
    case.send()
    case.store.finish_execution(case.identity, "failed")
    before = case.store.settlement(case.identity.operation_id, "student")
    path = f"/plans/operations/{case.identity.operation_id}/reconcile"
    case.actor[0] = "student"
    assert case.client.post(path, json={}).status_code == 403
    case.actor[0] = "admin"
    for value in ({"usage": {"input": 0}}, {"evidence": {"reliable": True}}, {"balance": "100"}):
        assert case.client.post(path, json=value).status_code == 422
    assert case.client.post("/plans/operations/unknown/reconcile").status_code == 404
    with case.store._transaction() as db:
        assert db.execute("SELECT COUNT(*) FROM reconciliation_audit").fetchone()[0] == 0
    result = case.client.post(path)
    assert result.status_code == 200 and result.json()["state"] == "pending_reconciliation"
    assert (
        result.json()["held_units"] == before["held_units"]
        and result.json()["consumed_units"] == "0"
    )
    assert len(case.outgoing) == 1


def test_conflicting_receipt_stays_pending_and_a_running_execution_is_not_finalized(receipt_case):
    case = receipt_case
    with case.store._transaction() as db:
        db.execute("""CREATE TRIGGER fail_settlement BEFORE UPDATE ON attempts
            WHEN json_extract(NEW.body, '$.status')='settled'
            BEGIN SELECT RAISE(ABORT, 'offline settlement failure'); END""")
    with pytest.raises(PlanAccessError):
        case.send()
    with case.store._transaction() as db:
        row = dict(db.execute("SELECT * FROM attempt_receipts").fetchone())
        db.execute("DROP TRIGGER fail_settlement")
    original = json.loads(row["body"])
    changed = {**original["usage"], "input": original["usage"]["input"] + 1}
    with pytest.raises(PlanAccessError) as captured:
        case.store.save_server_receipt(
            original["attempt_id"], original["fence"], changed, original["evidence"]
        )
    assert captured.value.code == "receipt_conflict"
    result = case.client.post(f"/plans/operations/{case.identity.operation_id}/reconcile")
    assert result.status_code == 409 and result.json()["detail"]["code"] == "receipt_conflict"
    state = case.store.settlement(case.identity.operation_id, "student")
    assert (
        state["state"] == "pending_reconciliation"
        and int(state["held_units"]) > 0
        and state["consumed_units"] == "0"
    )
    assert case.store.get_execution(case.identity.operation_id, "student")["state"] == "running"
    with case.store._transaction() as db:
        assert db.execute("SELECT proof, body, conflicted FROM attempt_receipts").fetchone()[:] == (
            row["proof"],
            row["body"],
            1,
        )
    assert len(case.outgoing) == 1


def test_reconciliation_of_current_attempt_does_not_finish_live_execution(receipt_case):
    case = receipt_case
    case.send()
    result = case.client.post(f"/plans/operations/{case.identity.operation_id}/reconcile")
    assert result.status_code == 200 and result.json()["state"] == "running"
    assert result.json()["held_units"] == "0" and result.json()["consumed_units"] == "100"
    assert len(case.outgoing) == 1


def test_reconciliation_cannot_release_cost_above_the_frozen_bound(receipt_case):
    case = receipt_case
    case.response.usage.update(completion_tokens=300000, total_tokens=300100)
    with pytest.raises(PlanAccessError) as captured:
        case.send()
    assert captured.value.code == "upper_bound_exceeded"
    case.store.finish_execution(case.identity, "failed")
    held = case.store.settlement(case.identity.operation_id, "student")["held_units"]
    result = case.client.post(f"/plans/operations/{case.identity.operation_id}/reconcile")
    assert result.status_code == 403 and result.json()["detail"]["code"] == "upper_bound_exceeded"
    state = case.store.settlement(case.identity.operation_id, "student")
    assert state["held_units"] == held and state["consumed_units"] == "0"
    with pytest.raises(PlanAccessError) as disabled:
        case.store.model_rate("student", "p", "m")
    assert disabled.value.code == "meter_disabled" and len(case.outgoing) == 1


def price_request(store):
    state = store.pricing_state()
    return {
        "base_price_version": state["latest_price_version"],
        "expected_revision": state["price_revision"],
        "document": json.dumps(state["price_versions"][0]["document"], ensure_ascii=False),
    }


def test_pricing_api_saved_versions_replay_and_draft_keeps_ready(api):
    client, store, _, _, valid = api
    request = price_request(store)
    document = json.loads(request["document"])
    document["entries"][0]["pricing"]["categories"]["input"] = {
        "status": "unknown",
        "reason": "待确认原生价",
    }
    request["document"] = json.dumps(document)
    preview = client.post("/plans/pricing/preview", json=request)
    assert preview.status_code == 200 and preview.json()["blockers"]
    body = {
        **request,
        "operation_id": "draft-price",
        "preview_digest": preview.json()["preview_digest"],
        "save_as": "ready",
    }
    assert client.post("/plans/pricing/versions", json=body).status_code == 403
    body["save_as"] = "draft"
    before = store.pricing_state()
    saved = client.post("/plans/pricing/versions", json=body)
    assert saved.status_code == 200, saved.text
    state = client.get("/plans/pricing").json()
    assert state["current_price_version"] == before["current_price_version"]
    assert state["latest_price_version"] == saved.json()["version"]
    valid[0] = False
    assert client.post("/plans/pricing/versions", json=body).json() == saved.json()
    assert client.get("/plans/operations/draft-price").json()["result"] == saved.json()
    conflict = client.post("/plans/pricing/versions", json={**body, "save_as": "ready"})
    assert (
        conflict.status_code == 409
        and conflict.json()["detail"]["error_code"] == "operation_conflict"
    )
    assert client.post("/plans/pricing/preview", json=request).status_code == 409


def test_pricing_api_positive_exact_n_and_server_rates_only(api):
    client, store, *_ = api
    state = store.pricing_state()
    body = {
        "operation_id": "explicit-n",
        "base_conversion_version": state["current_conversion_version"],
        "expected_revision": state["conversion_revision"],
        "points_per_cny": "0007",
    }
    saved = client.post("/plans/pricing/conversions", json=body)
    assert saved.status_code == 200 and saved.json()["points_per_cny"] == "7"
    assert (
        client.post("/plans/pricing/conversions", json={**body, "points_per_cny": "7"}).json()
        == saved.json()
    )
    reference = {
        "price_version": state["current_price_version"],
        "conversion_version": saved.json()["version"],
        "expected_price_revision": state["price_revision"],
        "expected_conversion_revision": saved.json()["revision"],
    }
    rates = client.post(
        "/plans/pricing/rates-preview",
        json={**reference, "models": [{"profile_id": "p", "model_id": "m"}]},
    )
    assert rates.status_code == 200 and rates.json()["blockers"] == []
    assert rates.json()["models"][0]["rates_units"]["input"] == "7000000"
    assert rates.json()["models"][0]["provenance"]["points_per_cny"] == "7"
    payload = {
        **template(),
        "pricing_ref": {**reference, "rate_preview_digest": rates.json()["rate_preview_digest"]},
    }
    assert (
        client.post(
            "/plans/templates",
            json={
                **payload,
                "models": [{"profile_id": "p", "model_id": "m", "rates": {"input": "1"}}],
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/plans/templates",
            json={
                **payload,
                "models": [{"profile_id": "p", "model_id": "m", "meter_id": "openai_text_v1"}],
            },
        ).status_code
        == 422
    )
    assert client.post("/plans/templates", json=payload).status_code == 200


@pytest.mark.parametrize(
    "value", [0, True, "0", "-1", "1.0", "1e3", "NaN", "１", "1000000000000000000"]
)
def test_pricing_api_rejects_invalid_conversion_without_operation(api, value):
    client, store, *_ = api
    state = store.pricing_state()
    response = client.post(
        "/plans/pricing/conversions",
        json={
            "operation_id": "invalid-n",
            "base_conversion_version": state["current_conversion_version"],
            "expected_revision": state["conversion_revision"],
            "points_per_cny": value,
        },
    )
    assert response.status_code == 422
    assert store.pricing_state() == state
    assert client.get("/plans/operations/invalid-n").json()["status"] == "unknown"


def test_pricing_api_duplicate_keys_and_non_text_document_are_rejected(api):
    client, store, *_ = api
    request = price_request(store)
    for document in ('{"schema_version":1,"schema_version":1}', json.loads(request["document"])):
        assert (
            client.post(
                "/plans/pricing/preview", json={**request, "document": document}
            ).status_code
            == 422
        )


def test_all_pricing_routes_authorize_before_opening_ledger(api, monkeypatch):
    client, store, actor, *_ = api
    request = price_request(store)
    actor[0] = "student"

    def forbidden_store():
        raise AssertionError("学生请求不得打开价格账库")

    monkeypatch.setattr(plans, "get_plan_store", forbidden_store)
    for method, path, body in [
        ("get", "/plans/pricing", None),
        ("get", "/plans/pricing/models", None),
        ("post", "/plans/pricing/preview", request),
        (
            "post",
            "/plans/pricing/versions",
            {**request, "operation_id": "no", "preview_digest": "x", "save_as": "ready"},
        ),
        ("post", "/plans/pricing/conversions", {"operation_id": "no", "points_per_cny": "1"}),
        (
            "post",
            "/plans/pricing/rates-preview",
            {
                "price_version": "p",
                "conversion_version": "n",
                "expected_price_revision": 1,
                "expected_conversion_revision": 1,
                "models": [],
            },
        ),
    ]:
        response = client.get(path) if method == "get" else client.post(path, json=body)
        assert response.status_code == 403, response.text


def test_student_api_deep_projection_excludes_private_source_and_cash(api):
    client, store, actor, *_ = api
    saved = client.post("/plans/templates", json=template()).json()
    assert "pricing_ref" in saved and "provenance" in saved["models"][0]
    assert client.post("/plans/actions", json=action(saved)).status_code == 200
    identity = BillingIdentity("student", "projection", "projection-execution", "offline_fixture")
    store.begin_execution(identity, {"input": "not public"})
    private = {
        "cost_cny": "999",
        "points_per_cny": "7",
        "source_url": "https://private.invalid/source",
        "api_key": "sentinel",
    }
    store.update_execution(
        identity,
        partial_result={
            "edited_text": "保留正文",
            **private,
            "suggestions": [{"label": "建议", "prompt": "内容", **private}],
        },
    )
    actor[0] = "student"
    snapshot = client.get("/plans/me").json()
    assert set(snapshot["plan"]) == {
        "template_id",
        "version",
        "name",
        "level",
        "total_units",
        "weekly_units",
        "duration_days",
        "models",
    }
    assert set(snapshot["plan"]["models"][0]) == {"profile_id", "model_id", "label", "rates_units"}
    result = client.get("/plans/operations/projection").json()["partial_result"]
    assert result == {
        "edited_text": "保留正文",
        "suggestions": [{"label": "建议", "prompt": "内容"}],
    }
    for output in (snapshot, result, client.get("/plans/operations/projection/settlement").json()):
        encoded = json.dumps(output)
        assert all(
            value not in encoded
            for value in (
                "pricing_ref",
                "provenance",
                "points_per_cny",
                "source_url",
                "api_key",
                "cost_cny",
                "binding_proof",
                "meter_id",
            )
        )


def test_admin_ops_endpoints_require_admin_and_resolve_one_pending_attempt(receipt_case):
    case = receipt_case
    case.response.usage = None
    case.send()
    case.store.finish_execution(case.identity, "failed")
    case.store.disable_meter("broken_meter", "thinking_not_disabled")
    reads = [
        "/plans/admin/pending",
        "/plans/admin/meters",
        "/plans/admin/usage",
        "/plans/admin/usage/attempts",
        "/plans/admin/relays",
        "/plans/admin/experience",
        "/plans/admin/data",
        "/plans/admin/data/export",
        "/plans/admin/data/students/student",
    ]
    case.actor[0] = "student"
    for path in reads:
        assert case.client.get(path).status_code == 403, path
    body = {"action": "release", "reason": "上游未计费"}
    assert case.client.post("/plans/admin/pending/x/resolve", json=body).status_code == 403
    restore = {"meter_id": "broken_meter", "reason": "已核对"}
    assert case.client.post("/plans/admin/meters/restore", json=restore).status_code == 403

    case.actor[0] = "admin"
    (row,) = case.client.get("/plans/admin/pending").json()
    assert row["username"] == "student" and row["operation_id"] == case.identity.operation_id
    path = f"/plans/admin/pending/{row['attempt_id']}/resolve"
    assert case.client.post(path, json={"action": "release", "reason": ""}).status_code == 422
    assert case.client.post(path, json={"action": "refund", "reason": "x"}).status_code == 422
    assert case.client.post("/plans/admin/pending/none/resolve", json=body).status_code == 404
    resolved = case.client.post(path, json=body)
    assert resolved.status_code == 200 and resolved.json()["status"] == "released"
    assert case.client.post(path, json=body).json() == resolved.json()
    other = {"action": "charge_upper_bound", "reason": "改主意"}
    assert case.client.post(path, json=other).status_code == 409
    assert case.client.get("/plans/admin/pending").json() == []
    settlement = case.client.get(f"/plans/operations/{case.identity.operation_id}/settlement")
    assert settlement.json()["state"] == "settled" and settlement.json()["held_units"] == "0"

    assert case.client.get("/plans/admin/meters").json()[0]["meter_id"] == "broken_meter"
    assert case.client.post("/plans/admin/meters/restore", json=restore).json()["restored"]
    assert case.client.get("/plans/admin/meters").json() == []

    usage = case.client.get("/plans/admin/usage", params={"group_by": "account"}).json()
    assert usage["total"]["calls"] == 1 and usage["groups"][0]["label"] == "student"
    assert case.client.get("/plans/admin/usage", params={"group_by": "x"}).status_code == 422
    assert case.client.get("/plans/admin/usage", params={"since": "bad"}).status_code == 422
    detail = case.client.get("/plans/admin/usage/attempts", params={"limit": 1}).json()
    assert detail["total"] == 1 and detail["items"][0]["username"] == "student"
    assert isinstance(case.client.get("/plans/admin/relays").json(), list)
    assert case.client.get("/plans/admin/experience", params={"days": 30}).json()["days"] == 30
    assert case.client.get("/plans/admin/experience", params={"days": 0}).status_code == 422
    seen = case.client.get("/plans/admin/data", params={"days": 30}).json()
    assert seen["days"] == len(seen["daily"]) == 30
    for days in (0, 91):
        assert case.client.get("/plans/admin/data", params={"days": days}).status_code == 422
    missing = case.client.get("/plans/admin/data/students/nobody")
    assert missing.status_code == 404 and missing.json()["detail"]["code"] == "account_missing"
    exported = case.client.get("/plans/admin/data/export")
    assert exported.content[:2] == b"PK" and "no-store" in exported.headers["cache-control"]
    assert exported.headers["content-disposition"].endswith('.xlsx"')


def test_admin_says_why_a_catalog_model_cannot_be_sold(api, monkeypatch):
    """目录里有、却没有可信计量器的模型不再被悄悄丢掉：连同原因一起交给管理员页面。"""
    from deeptutor.services.llm.config import LLMConfig
    from tests.services.plans.conftest import install_price_catalog

    client, *_ = api

    def relay(model_id, **overrides):
        values = {
            "profile_id": "relay",
            "model_id": model_id,
            "model": model_id,
            "api_key": "offline-fixture-key",
            "provider_name": "deepseek",
            "binding": "deepseek",
            "base_url": "https://relay.example.com/v1",
            "reasoning_effort": "none",
            "context_window": 128000,
        }
        return LLMConfig(**{**values, **overrides})

    configs = {
        "ok": relay("ok"),
        "no-window": relay("no-window", context_window=None),
        "plain-http": relay("plain-http", base_url="http://relay.example.com/v1"),
        "thinking": relay("thinking", reasoning_effort="high"),
        "deepseek-default": relay("deepseek-default", reasoning_effort=None),
        "responses-api": relay("responses-api", wire_api="responses"),
        "odd-header": relay("odd-header", extra_headers={"x-tenant": "a"}),
    }
    install_price_catalog(monkeypatch, configs)
    options = [
        {"profile_id": "relay", "model_id": name, "model": name, "profile_name": "Relay"}
        for name in configs
    ]
    monkeypatch.setattr(plans, "list_llm_options", lambda _: {"options": options})

    body = client.get("/plans/admin").json()

    assert [row["model_id"] for row in body["models"]] == ["ok"]
    assert body["models"][0]["available_meter_ids"] == ["relay_chat_v1"]
    assert "reason" not in body["models"][0]
    reasons = {row["model_id"]: row["reason"] for row in body["unavailable_models"]}
    assert reasons == {
        "no-window": "Declare this model's context window to sell it",
        "plain-http": "The endpoint is outside the fixed meter contract",
        "thinking": "Thinking requires a separate reliable meter",
        "deepseek-default": "Set this DeepSeek model's reasoning effort to none to sell it",
        "responses-api": "The relay meter needs an OpenAI-compatible chat API",
        "odd-header": "Unknown header semantics are not metered",
    }
    # 原样带回目录里的名字，页面才能指出是哪一个。
    assert {row["profile_name"] for row in body["unavailable_models"]} == {"Relay"}
    # 页面按这句英文原话去查译文：计量器改了措辞，这里要跟着失败，而不是让中文界面悄悄退回英文。
    zh = json.loads(
        (Path(__file__).resolve().parents[2] / "web/locales/zh/app.json").read_text(
            encoding="utf-8"
        )
    )
    assert all(reason in zh and zh[reason] != reason for reason in reasons.values())


def test_admin_plans_has_no_unavailable_models_when_the_catalog_is_empty(api):
    client, *_ = api

    body = client.get("/plans/admin").json()

    assert body["models"] == []
    assert body["unavailable_models"] == []


def test_pricing_form_rows_carry_the_real_binding_and_a_document_built_from_them_previews_clean(
    api, monkeypatch
):
    """价格表单不让管理员手抄供应商名和实际型号：服务端按同一套绑定给出，照着写的文档预览不报阻塞。"""
    from deeptutor.services.llm.config import LLMConfig
    from tests.services.plans.conftest import install_price_catalog

    client, store, *_ = api
    configs = {
        "ok": LLMConfig(
            profile_id="relay",
            model_id="flash",
            model="deepseek-v4-flash",
            api_key="offline-fixture-key",
            provider_name="deepseek",
            binding="deepseek",
            base_url="https://relay.example.com/v1",
        )
    }
    install_price_catalog(monkeypatch, configs)
    options = [
        {
            "profile_id": "relay",
            "model_id": "flash",
            "model": "deepseek-v4-flash",
            "model_name": "Flash",
            "profile_name": "Relay",
        },
        # 目录列得出、却绑不出真实端点的模型（这里是目录里没有它）：带原因返回，不让整个接口失败。
        {"profile_id": "relay", "model_id": "ghost", "model": "ghost", "profile_name": "Relay"},
    ]
    monkeypatch.setattr(plans, "list_llm_options", lambda _: {"options": options})

    body = client.get("/plans/pricing/models").json()

    assert body["models"][0] == {
        "profile_id": "relay",
        "model_id": "flash",
        "model_name": "Flash",
        "profile_name": "Relay",
        "provider_name": "deepseek",
        "supplier_model": "deepseek-v4-flash",
        "reason": "",
    }
    ghost = body["models"][1]
    assert (ghost["provider_name"], ghost["supplier_model"]) == ("", "")
    assert ghost["reason"] == "离线fixture目录无此绑定" or ghost["reason"]

    row = body["models"][0]
    state = store.pricing_state()
    document = {
        "schema_version": 1,
        "currency": "CNY",
        "unit": "1M_tokens",
        "entries": [
            {
                "provider_name": row["provider_name"],
                "profile_id": row["profile_id"],
                "model_id": row["model_id"],
                "supplier_model": row["supplier_model"],
                "source_url": "https://relay.example.com/prices",
                "checked_at": "2026-12-15T08:00:00Z",
                "effective_from": "2026-12-15T00:00:00Z",
                "effective_until": None,
                "billing_time_basis": "request_start",
                "billing_time_basis_source": "单一统一价，不分时段（价格表单生成）",
                "pricing": {
                    "kind": "flat",
                    "categories": {
                        "input": {"status": "priced", "price_cny": "2.000000"},
                        "output": {"status": "priced", "price_cny": "8.000000"},
                        "cache_read": {
                            "status": "included",
                            "included_in": "input",
                            "contract_evidence": "按价目页",
                        },
                        "cache_write": {
                            "status": "included",
                            "included_in": "input",
                            "contract_evidence": "按价目页",
                        },
                        "reasoning": {
                            "status": "included",
                            "included_in": "output",
                            "contract_evidence": "按价目页",
                        },
                    },
                },
            }
        ],
    }
    preview = client.post(
        "/plans/pricing/preview",
        json={
            "base_price_version": state["latest_price_version"],
            "expected_revision": state["price_revision"],
            "document": json.dumps(document),
        },
    )
    assert preview.status_code == 200, preview.text
    assert preview.json()["blockers"] == []


def test_pricing_form_rows_are_not_available_to_students(api):
    client, _, actor, *_ = api
    actor[0] = "student"
    assert client.get("/plans/pricing/models").status_code == 403
