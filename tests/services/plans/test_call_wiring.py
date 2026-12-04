"""离线 SDK mock + 真实私有 SQLite 积分账本；不代表在线 provider 签收。

硬界来源：OpenAI /api/docs/models/gpt-4o、gpt-4o-mini；Anthropic
https://platform.claude.com/docs/en/models/sonnet-4-5/overview。
Azure deployment 名称不能证明实际模型版本，学生负例要求零 create/send；管理员仅维护审计。
"""

from types import SimpleNamespace as NS
from uuid import uuid4

import pytest

from deeptutor.services.llm import metrics
from deeptutor.services.llm.config import LLMConfig
from deeptutor.services.plans.access import BillingIdentity, PlanAccessError, billing_scope
from deeptutor.services.plans.points import charge_units
from deeptutor.services.plans.store import PlanStore

_ACTUAL_CATALOG_BINDING = metrics._catalog_binding


@pytest.fixture
def wired(tmp_path, monkeypatch, request):
    from deeptutor.services.plans import store as store_module
    from tests.services.plans.conftest import install_price_catalog, make_priced_payload

    store = PlanStore(tmp_path / "plans.sqlite3", clock=lambda: 2000000)
    configs = {}
    specs = [
        ("openai", "gpt-4o-2024-08-06", "https://api.openai.com/v1", "openai_text_v1"),
        (
            "azure_openai",
            "gpt-4o-2024-08-06",
            "https://test.openai.azure.com/openai/v1",
            "azure_openai_text_v1",
        ),
        (
            "anthropic",
            "claude-sonnet-4-5-20250929",
            "https://api.anthropic.com",
            "anthropic_text_v1",
        ),
    ]
    models = []
    for backend, model, endpoint, meter in specs:
        if backend == "openai" and getattr(request.node, "callspec", None):
            model = request.node.callspec.params.get("initial_model", model)
        config = LLMConfig(
            model=model,
            api_key="fake-key",
            base_url=endpoint,
            binding=backend,
            provider_name=backend,
            profile_id=backend,
            model_id="model",
        )
        if (
            backend == "openai"
            and getattr(request.node, "callspec", None)
            and request.node.callspec.params.get("kind") == "responses"
        ):
            config = config.model_copy({"wire_api": "responses", "api_format": "openai_responses"})
        configs[backend] = config
        rates = {
            "input": "1",
            "output": "2",
            "cache_read": "3",
            "cache_write": "4" if backend == "anthropic" else "0",
            "reasoning": "0",
        }
        if backend != "azure_openai":
            models.append(
                {"profile_id": backend, "model_id": "model", "meter_id": meter, "rates": rates}
            )
    referenced = getattr(
        request.node, "callspec", None
    ) is None or request.node.callspec.params.get("referenced", True)
    install_price_catalog(monkeypatch, configs, referenced=referenced)
    quota_points = (
        request.node.callspec.params.get("quota_points", "10")
        if getattr(request.node, "callspec", None)
        else "10"
    )
    payload = {
        "operation_id": "template",
        "kind": "plan",
        "enabled": True,
        "name": "隔离 fixture",
        "level": 1,
        "duration_days": 14,
        "total_points": quota_points,
        "weekly_points": quota_points,
        "models": models,
    }
    template = store.save_template("admin", make_priced_payload(store, "admin", payload))
    store.apply_action(
        "admin",
        {
            "operation_id": "activate",
            "action": "activate",
            "account_id": "student",
            "template_id": template["template_id"],
            "version": template["version"],
            "period_id": None,
            "expected_revision": None,
            "source_note": "离线测试 fixture",
        },
    )
    monkeypatch.setattr(store_module, "get_plan_store", lambda: store)
    monkeypatch.setattr(
        "deeptutor.multi_user.identity.get_user_by_id",
        lambda account: (
            None,
            {"id": account, "role": "admin" if account == "admin" else "user", "disabled": False},
        ),
    )
    identity = BillingIdentity("student", "operation", uuid4().hex, "offline_fixture")
    return store, configs, identity


def raw_response(config, kind):
    if kind == "anthropic":
        return NS(
            model=config.model,
            content=[NS(type="text", text="ok")],
            stop_reason="end_turn",
            usage=NS(
                input_tokens=80,
                output_tokens=10,
                cache_read_input_tokens=20,
                cache_creation_input_tokens=5,
            ),
        )
    usage = {"total_tokens": 110}
    if kind == "chat":
        usage.update(
            prompt_tokens=100,
            completion_tokens=10,
            prompt_tokens_details={"cached_tokens": 20},
            completion_tokens_details={"reasoning_tokens": 0},
        )
        return NS(
            model=config.model,
            usage=usage,
            choices=[NS(finish_reason="stop", message=NS(content="ok", tool_calls=None))],
        )
    usage.update(
        input_tokens=100,
        output_tokens=10,
        input_tokens_details={"cached_tokens": 20},
        output_tokens_details={"reasoning_tokens": 0},
    )
    return NS(
        model=config.model,
        usage=usage,
        status="completed",
        output=[NS(type="message", content=[NS(type="output_text", text="ok", annotations=[])])],
    )


def reject_sqlite_settlement(store, pending_failure=False):
    with store._transaction() as db:
        db.execute("""CREATE TRIGGER reject_settlement BEFORE UPDATE ON attempts
            WHEN json_extract(NEW.body, '$.status') = 'settled'
            BEGIN SELECT RAISE(ABORT, 'fixture settlement write rejected'); END""")
        if pending_failure:
            db.execute("""CREATE TRIGGER reject_reconciliation BEFORE UPDATE ON attempts
                WHEN json_extract(NEW.body, '$.status') = 'pending_reconciliation'
                BEGIN SELECT RAISE(ABORT, 'fixture reconciliation write rejected'); END""")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "backend,kind", [("openai", "chat"), ("openai", "responses"), ("anthropic", "anthropic")]
)
async def test_supported_providers_send_with_hold_and_settle_raw_once(
    wired, monkeypatch, backend, kind
):
    store, configs, identity = wired
    config = configs[backend]
    sent = []

    async def create(**body):
        attempts = store.settlement(identity.operation_id, identity.account_id)["attempts"]
        assert attempts[-1]["status"] == "dispatching"
        sent.append(body)
        return raw_response(config, kind)

    client = NS(
        chat=NS(completions=NS(create=create)),
        responses=NS(create=create),
        messages=NS(create=create),
    )
    if backend == "anthropic":
        import anthropic

        from deeptutor.services.llm.provider_core.anthropic_provider import AnthropicProvider

        monkeypatch.setattr(anthropic, "AsyncAnthropic", lambda **kwargs: client)
        provider = AnthropicProvider(
            api_key="fake-key", api_base=config.base_url, default_model=config.model
        )
    else:
        from deeptutor.services.llm.provider_core import openai_compat_provider as module
        from deeptutor.services.provider_registry import find_by_name

        monkeypatch.setattr(module, "AsyncOpenAI", lambda **kwargs: client)
        provider = module.OpenAICompatProvider(
            api_key="fake-key",
            api_base=config.base_url,
            default_model=config.model,
            spec=find_by_name("openai"),
            provider_name="openai",
            wire_api="responses" if kind == "responses" else "chat_completions",
            configure_env=False,
        )
    provider._billing_config = config
    with billing_scope(identity):
        result = await provider.chat(messages=[{"role": "user", "content": "test"}], max_tokens=50)
    assert result.content == "ok"
    assert len(sent) == 1
    settlement = store.settlement(identity.operation_id, identity.account_id)
    assert [a["status"] for a in settlement["attempts"]] == ["settled"]
    usage = metrics.normalize_plan_usage(raw_response(config, kind).usage, kind)
    expected = charge_units(usage, store.model_rate("student", backend, "model")["rates"])
    assert int(settlement["consumed_units"]) == expected
    assert int(settlement["held_units"]) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("admin", [False, True])
async def test_azure_requires_verified_deployment_and_only_allows_admin_maintenance(
    wired, monkeypatch, admin
):
    from deeptutor.services.llm.provider_core import azure_openai_provider as module

    store, configs, student = wired
    config = configs["azure_openai"]
    sent = []

    async def create(**body):
        sent.append(body)
        return raw_response(config, "responses")

    monkeypatch.setattr(module, "AsyncOpenAI", lambda **kwargs: NS(responses=NS(create=create)))
    provider = module.AzureOpenAIProvider(
        api_key="fake-key", api_base=config.base_url, default_model=config.model
    )
    provider._billing_config = config
    identity = (
        BillingIdentity("admin", "azure-maintenance", uuid4().hex, "offline_fixture", True)
        if admin
        else student
    )
    with billing_scope(identity):
        if admin:
            assert (
                await provider.chat(messages=[{"role": "user", "content": "test"}], max_tokens=50)
            ).content == "ok"
        else:
            with pytest.raises(PlanAccessError) as caught:
                await provider.chat(messages=[{"role": "user", "content": "test"}], max_tokens=50)
            assert caught.value.code == "model_forbidden"
    attempts = store.settlement(identity.operation_id, identity.account_id)["attempts"]
    assert len(sent) == int(admin)
    assert [item["status"] for item in attempts] == (["maintenance"] if admin else [])
    assert not any(item["provider"] == "azure_openai" for item in metrics.public_plan_meters())
    with pytest.raises(PlanAccessError):
        metrics.validate_plan_meter("azure_openai", "model", "azure_openai_text_v1")


@pytest.mark.asyncio
@pytest.mark.parametrize("initial_model", ["gpt-4o-mini-2024-07-18"])
@pytest.mark.parametrize("drift", ["same-meter-model", "same-name-provider", "endpoint", "wire"])
async def test_frozen_price_binding_drift_hides_candidate_and_sends_nothing(
    wired, monkeypatch, initial_model, drift
):
    from deeptutor.multi_user import model_access

    store, configs, identity = wired
    config = configs["openai"]
    assert config.model == initial_model
    monkeypatch.setattr(model_access, "get_current_user", lambda: NS(id="student", is_admin=False))
    before = model_access.redacted_model_access("student")["llm"]
    assert any(row["profile_id"] == "openai" for row in before)
    if drift == "same-meter-model":
        config.model = "gpt-4o-2024-08-06"
    elif drift == "same-name-provider":
        config.provider_name = config.binding = "anthropic"
    elif drift == "endpoint":
        config.effective_url = config.base_url = "https://other.invalid/v1"
    else:
        config.wire_api = "responses"
    assert not any(
        row["profile_id"] == "openai"
        for row in model_access.redacted_model_access("student")["llm"]
    )
    sent = []

    async def create(**body):
        sent.append(body)
        return raw_response(config, "chat")

    with billing_scope(identity), pytest.raises(PlanAccessError) as denied:
        await metrics.plan_physical_call(
            create,
            config=config,
            kind="chat",
            endpoint=config.base_url,
            body={"model": config.model, "max_tokens": 50},
        )
    assert denied.value.code == "binding_changed"
    assert sent == [] and store.settlement(identity.operation_id, "student")["attempts"] == []


@pytest.mark.asyncio
@pytest.mark.parametrize("drift", ["actual-config", "body-model", "endpoint", "wire"])
async def test_binding_change_after_reservation_releases_unsent_hold_and_never_dispatches(
    wired, monkeypatch, drift
):
    store, configs, identity = wired
    config = configs["openai"]
    endpoint = config.base_url
    body = {"model": config.model, "max_tokens": 50}
    original = store.reserve_attempt
    reservations, sent = [], []

    def reserve(*args, **kwargs):
        attempt = original(*args, **kwargs)
        reservations.append(attempt["attempt_id"])
        if drift == "actual-config":
            config.model = "gpt-4o-mini-2024-07-18"
        elif drift == "body-model":
            body["model"] = "gpt-4o-mini-2024-07-18"
        elif drift == "endpoint":
            config.effective_url = "https://other.invalid/v1"
        else:
            config.wire_api = "responses"
        return attempt

    async def create(**kwargs):
        sent.append(kwargs)
        return raw_response(config, "chat")

    monkeypatch.setattr(store, "reserve_attempt", reserve)
    with billing_scope(identity), pytest.raises(PlanAccessError):
        await metrics.plan_physical_call(
            create, config=config, kind="chat", endpoint=endpoint, body=body
        )
    settlement = store.settlement(identity.operation_id, "student")
    assert len(reservations) == 1 and sent == []
    assert [item["status"] for item in settlement["attempts"]] == ["released"]
    assert settlement["held_units"] == "0" and settlement["consumed_units"] == "0"


@pytest.mark.asyncio
@pytest.mark.parametrize("referenced", [False, True])
async def test_catalog_becoming_private_blocks_existing_student_scope_before_send(
    wired, monkeypatch, referenced
):
    from deeptutor.multi_user.model_access import admin_catalog

    store, configs, identity = wired
    config = configs["openai"]
    catalog = admin_catalog()
    profile = next(p for p in catalog["services"]["llm"]["profiles"] if p["id"] == "openai")
    connection = next(c for c in catalog["connections"] if c["id"] == "offline-connection-openai")
    monkeypatch.setattr("deeptutor.multi_user.model_access.admin_catalog", lambda: catalog)
    monkeypatch.setattr(
        "deeptutor.services.config.provider_runtime.resolve_llm_runtime_config",
        lambda **kwargs: config,
    )
    monkeypatch.setattr(metrics, "_catalog_binding", _ACTUAL_CATALOG_BINDING)
    sent = []

    async def create(**body):
        sent.append(body)
        return raw_response(config, "chat")

    body = {"model": config.model, "max_tokens": 50}
    with billing_scope(identity):
        await metrics.plan_physical_call(
            create, config=config, kind="chat", endpoint=config.base_url, body=body
        )
        (connection if referenced else profile)["owner_bound"] = True
        with pytest.raises(PlanAccessError) as caught:
            await metrics.plan_physical_call(
                create, config=config, kind="chat", endpoint=config.base_url, body=body
            )
        assert caught.value.code == "unmetered_path"
        with pytest.raises(PlanAccessError):
            metrics.validate_plan_meter("openai", "model", "openai_text_v1")
    assert len(sent) == 1
    assert len(store.settlement(identity.operation_id, "student")["attempts"]) == 1
    admin = BillingIdentity("admin", "private-maintenance", uuid4().hex, "offline_fixture", True)
    with billing_scope(admin):
        await metrics.plan_physical_call(
            create, config=config, kind="chat", endpoint=config.base_url, body=body
        )
    assert len(sent) == 2
    assert [a["status"] for a in store.settlement(admin.operation_id, "admin")["attempts"]] == [
        "maintenance"
    ]


@pytest.mark.asyncio
async def test_key_rotation_reserves_each_actual_send_and_releases_the_rejected_hold(
    wired, monkeypatch
):
    store, configs, identity = wired
    config = configs["openai"].model_copy({"api_key": ["key1", "key2"]})
    configs["openai"] = config
    from deeptutor.services.llm.provider_core import openai_compat_provider as module
    from deeptutor.services.provider_registry import find_by_name

    calls = []

    class Rejected(Exception):
        status_code = 429

    async def create(**body):
        calls.append(body)
        if len(calls) == 1:
            raise Rejected("429")
        return raw_response(config, "chat")

    monkeypatch.setattr(
        module, "AsyncOpenAI", lambda **kwargs: NS(chat=NS(completions=NS(create=create)))
    )
    provider = module.OpenAICompatProvider(
        api_key=config.api_key,
        api_base=config.base_url,
        default_model=config.model,
        provider_name="openai",
        spec=find_by_name("openai"),
        wire_api="chat_completions",
        configure_env=False,
    )
    provider._billing_config = config
    with billing_scope(identity):
        await provider.chat(messages=[{"role": "user", "content": "test"}], max_tokens=50)
    attempts = store.settlement(identity.operation_id, identity.account_id)["attempts"]
    assert len(calls) == len(attempts) == 2
    assert [a["status"] for a in attempts] == ["released", "settled"]
    assert calls[0]["extra_headers"]["Authorization"] != calls[1]["extra_headers"]["Authorization"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "disabled,role,code",
    [(True, "user", "billing_identity_missing"), (False, "admin", "billing_identity_changed")],
)
async def test_account_change_during_key_retry_blocks_next_physical_send(
    wired, monkeypatch, disabled, role, code
):
    store, configs, identity = wired
    config = configs["openai"].model_copy({"api_key": ["key1", "key2"]})
    configs["openai"] = config
    from deeptutor.services.llm.provider_core import openai_compat_provider as module
    from deeptutor.services.provider_registry import find_by_name

    account = {"id": "student", "role": "user", "disabled": False}
    monkeypatch.setattr(
        "deeptutor.multi_user.identity.get_user_by_id", lambda account_id: (None, account)
    )
    calls = []

    class Rejected(Exception):
        status_code = 429

    async def create(**body):
        calls.append(body)
        account.update(disabled=disabled, role=role)
        raise Rejected("429")

    monkeypatch.setattr(
        module, "AsyncOpenAI", lambda **kwargs: NS(chat=NS(completions=NS(create=create)))
    )
    provider = module.OpenAICompatProvider(
        api_key=config.api_key,
        api_base=config.base_url,
        default_model=config.model,
        provider_name="openai",
        spec=find_by_name("openai"),
        wire_api="chat_completions",
        configure_env=False,
    )
    provider._billing_config = config
    with billing_scope(identity), pytest.raises(PlanAccessError) as caught:
        await provider.chat(messages=[{"role": "user", "content": "test"}], max_tokens=50)
    assert caught.value.code == code
    assert len(calls) == 1
    attempts = store.settlement(identity.operation_id, identity.account_id)["attempts"]
    assert len(attempts) == 1 and attempts[0]["status"] == "released"


@pytest.mark.parametrize("disabled,role", [(True, "admin"), (False, "user")])
def test_revoked_admin_cannot_refresh_opaque_provider_credentials(
    wired, monkeypatch, disabled, role
):
    monkeypatch.setattr(
        "deeptutor.multi_user.identity.get_user_by_id",
        lambda account_id: (None, {"id": "admin", "disabled": disabled, "role": role}),
    )
    with (
        billing_scope(
            BillingIdentity("admin", "maintenance", uuid4().hex, "offline_fixture", True)
        ),
        pytest.raises(PlanAccessError),
    ):
        metrics.require_unmetered_admin("opaque_sdk")


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["chat", "responses"])
async def test_stream_settles_once_and_missing_trailer_stays_pending(wired, kind):
    store, configs, identity = wired
    config = configs["openai"]
    final = raw_response(config, kind)

    async def chunks():
        yield NS(type="delta", usage=None)
        yield NS(type="response.completed", response=final) if kind == "responses" else final
        yield NS(type="response.completed", response=final) if kind == "responses" else final

    async def create(**kwargs):
        return chunks()

    body = {
        "model": config.model,
        "stream": True,
        "max_tokens" if kind == "chat" else "max_output_tokens": 50,
    }
    with billing_scope(identity):
        stream = await metrics.plan_physical_call(
            create, config=config, kind=kind, endpoint=config.base_url, body=body
        )
        async for _ in stream:
            pass
        await stream.close()
        body["stream"] = True
        empty = await metrics.plan_physical_call(
            lambda **kwargs: _empty_stream(),
            config=config,
            kind=kind,
            endpoint=config.base_url,
            body=body,
        )
        await empty.close()
    assert [
        a["status"] for a in store.settlement(identity.operation_id, "student")["attempts"]
    ] == ["settled", "pending_reconciliation"]


async def _empty_stream():
    async def chunks():
        if False:
            yield None

    return chunks()


@pytest.mark.parametrize(
    "mutation",
    [
        {"model": "gpt-4o"},
        {"max_tokens": None},
        {"max_tokens": 20000},
        {"n": 2},
        {"extra_body": {"max_tokens": 100000}},
        {"reasoning_effort": "high"},
        {"tools": [{"type": "web_search_preview"}]},
        {
            "messages": [
                {
                    "role": "user",
                    "content": [{"type": "image_url", "image_url": {"url": "https://test"}}],
                }
            ]
        },
        {"messages": [{"role": "user", "content": [{"type": "unknown", "data": "test"}]}]},
        {"extra_headers": {"Host": "gateway.invalid"}},
    ],
)
def test_final_wire_unknown_semantics_deny_before_send(wired, mutation):
    store, configs, identity = wired
    config = configs["openai"]
    body = {
        "model": config.model,
        "messages": [{"role": "user", "content": "test"}],
        "max_tokens": 50,
        **mutation,
    }
    with billing_scope(identity), pytest.raises(PlanAccessError):
        metrics.begin_plan_attempt(config, "chat", body, config.base_url)
    assert store.settlement(identity.operation_id, "student")["attempts"] == []


@pytest.mark.parametrize(
    "usage",
    [
        None,
        {"prompt_tokens": -1, "completion_tokens": 0},
        {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
        {
            "prompt_tokens": 100,
            "completion_tokens": 10,
            "total_tokens": 110,
            "prompt_tokens_details": {"cached_tokens": 101},
        },
        {
            "prompt_tokens": 100,
            "completion_tokens": 10,
            "total_tokens": 110,
            "prompt_tokens_details": {"cached_tokens": 0},
            "completion_tokens_details": {"reasoning_tokens": 2},
        },
        {
            "prompt_tokens": True,
            "completion_tokens": 0,
            "total_tokens": 1,
            "prompt_tokens_details": {"cached_tokens": 0},
        },
    ],
)
def test_incomplete_or_conflicting_usage_never_becomes_zero(usage):
    with pytest.raises(ValueError):
        metrics.normalize_plan_usage(usage, "chat")


def test_reliable_zero_usage_is_explicit():
    raw = {
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "total_tokens": 0,
        "prompt_tokens_details": {"cached_tokens": 0},
    }
    assert metrics.normalize_plan_usage(raw, "chat") == dict.fromkeys(metrics._CATEGORIES, 0)


def test_endpoint_model_cache_and_rates_are_versioned(wired):
    store, configs, identity = wired
    rates = store.model_rate("student", "openai", "model")["rates"]
    body = {"model": configs["openai"].model, "max_tokens": 50}
    assert (
        metrics.plan_request_bound(configs["openai"], "openai_text_v1", "chat", body, rates)
        == 384100
    )
    for endpoint in (
        "https://api.openai.com.evil/v1",
        "http://api.openai.com/v1",
        "https://proxy.test/v1",
    ):
        with pytest.raises(PlanAccessError):
            metrics._validate_endpoint(endpoint, "openai")
    for model in ("gpt-4o", "gpt-4o-2024-11-20", "gpt-6"):
        with pytest.raises(PlanAccessError):
            metrics._validate_meter_binding(
                configs["openai"].model_copy({"model": model}), "openai_text_v1"
            )
    with pytest.raises(PlanAccessError):
        metrics._text_only({"cache_control": {"type": "ephemeral", "ttl": "1h"}}, anthropic=True)
    with pytest.raises(PlanAccessError):
        metrics._validate_rates({**rates, "reasoning": 1}, "chat")


def test_missing_identity_and_credential_owner_cannot_supply_payer(wired):
    _, configs, _ = wired
    with pytest.raises(PlanAccessError, match="trusted billing"):
        metrics.begin_plan_attempt(configs["openai"], "chat", {}, configs["openai"].base_url)


@pytest.mark.asyncio
async def test_permission_error_bypasses_retry_and_image_fallback():
    from deeptutor.services.llm.provider_core import OpenAICompatProvider

    provider = object.__new__(OpenAICompatProvider)
    provider.default_model = "gpt-4o"
    calls = []

    async def denied(**kwargs):
        calls.append(kwargs)
        raise PlanAccessError("admission_insufficient", "image unsupported quota denial")

    with pytest.raises(PlanAccessError):
        await provider._call_with_retry(
            denied,
            messages=[{"role": "user", "content": [{"type": "image_url"}]}],
            tools=None,
            model="gpt-4o",
            max_tokens=50,
            temperature=0.7,
            reasoning_effort=None,
            tool_choice=None,
            retry_delays=[0],
            allow_image_fallback=True,
        )
    assert len(calls) == 1


@pytest.mark.asyncio
async def test_missing_raw_usage_retains_hold_and_admin_uses_separate_audit(wired):
    store, configs, identity = wired
    config = configs["openai"]

    async def create(**body):
        return NS(model=config.model, usage=None)

    body = {"model": config.model, "max_tokens": 50}
    with billing_scope(identity):
        await metrics.plan_physical_call(
            create, config=config, kind="chat", endpoint=config.base_url, body=body
        )
    assert store.settlement(identity.operation_id, "student")["state"] == "pending_reconciliation"
    admin = BillingIdentity("admin", "maintenance", uuid4().hex, "offline_maintenance", True)
    with billing_scope(admin):
        await metrics.plan_physical_call(
            create, config=config, kind="chat", endpoint=config.base_url, body=body
        )
    assert [a["status"] for a in store.settlement("maintenance", "admin")["attempts"]] == [
        "maintenance"
    ]
    assert int(store.settlement("maintenance", "admin")["held_units"]) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["chat", "responses", "anthropic"])
@pytest.mark.parametrize("pending_failure", [False, True])
async def test_sqlite_settlement_failure_keeps_body_hold_and_original_operation(
    wired, kind, pending_failure
):
    store, configs, identity = wired
    config = configs["anthropic" if kind == "anthropic" else "openai"]
    body = {"model": config.model, "max_output_tokens" if kind == "responses" else "max_tokens": 50}
    payload = {"wire_api": kind, "body": body}
    assert store.begin_execution(identity, payload)["created"]
    response = raw_response(config, kind)
    response.private_trace = {"api_key": "must-not-copy-fixture-secret"}
    outgoing = []

    async def create(**kwargs):
        outgoing.append(kwargs)
        # 真实 SQLite UPDATE 事务失败：period 写入会回滚，已发 hold 不可退款。
        reject_sqlite_settlement(store, pending_failure)
        return response

    with billing_scope(identity), pytest.raises(PlanAccessError) as caught:
        await metrics.plan_physical_call(
            create, config=config, kind=kind, endpoint=config.base_url, body=body
        )
    error = caught.value
    assert error.code == "ledger_unavailable"
    assert error.partial_text == "ok"
    assert "fixture settlement write rejected" in str(error.__cause__)
    assert not hasattr(error, "raw_response") and "fixture-secret" not in error.partial_text
    if pending_failure:
        assert error.reconciliation_error.code == "ledger_unavailable"
        assert "fixture reconciliation write rejected" in str(error.reconciliation_error.__cause__)
    else:
        assert not hasattr(error, "reconciliation_error")
    receipt = store.settlement(identity.operation_id, identity.account_id)
    assert len(outgoing) == len(receipt["attempts"]) == 1
    assert receipt["attempts"][0]["status"] == (
        "dispatching" if pending_failure else "pending_reconciliation"
    )
    assert int(receipt["held_units"]) > 0 and int(receipt["consumed_units"]) == 0
    store.finish_execution(identity, "failed")
    recovered = BillingIdentity(
        identity.account_id, identity.operation_id, uuid4().hex, identity.source
    )
    claim = store.begin_execution(recovered, payload)
    assert not claim["created"] and claim["execution_id"] == identity.execution_id
    assert len(outgoing) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["chat", "responses", "anthropic"])
@pytest.mark.parametrize("pending_failure", [False, True])
async def test_receipt_write_failure_preserves_original_error_body_and_hold(
    wired, kind, pending_failure
):
    store, configs, identity = wired
    config = configs["anthropic" if kind == "anthropic" else "openai"]
    outgoing = []

    async def create(**body):
        outgoing.append(body)
        with store._transaction() as db:
            db.execute("""CREATE TRIGGER fail_receipt BEFORE INSERT ON attempt_receipts
                BEGIN SELECT RAISE(ABORT, 'offline receipt failure'); END""")
            if pending_failure:
                db.execute("""CREATE TRIGGER fail_pending BEFORE UPDATE ON attempts
                    WHEN json_extract(NEW.body, '$.status')='pending_reconciliation'
                    BEGIN SELECT RAISE(ABORT, 'offline pending failure'); END""")
        return raw_response(config, kind)

    with billing_scope(identity), pytest.raises(PlanAccessError) as captured:
        await metrics.plan_physical_call(
            create,
            config=config,
            kind=kind,
            endpoint=config.base_url,
            body={
                "model": config.model,
                "max_output_tokens" if kind == "responses" else "max_tokens": 50,
            },
        )
    assert captured.value.code == "ledger_unavailable" and captured.value.partial_text == "ok"
    assert "offline receipt failure" in str(captured.value.__cause__)
    if pending_failure:
        assert "offline pending failure" in str(captured.value.reconciliation_error.__cause__)
    with store._transaction() as db:
        assert db.execute("SELECT COUNT(*) FROM attempt_receipts").fetchone()[0] == 0
    assert len(outgoing) == 1
    assert int(store.settlement(identity.operation_id, "student")["held_units"]) > 0


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["chat", "responses", "anthropic"])
async def test_stream_settlement_error_survives_pending_failure_and_close(wired, kind):
    store, configs, identity = wired
    config = configs["anthropic" if kind == "anthropic" else "openai"]
    body = {"model": config.model, "max_output_tokens" if kind == "responses" else "max_tokens": 50}
    outgoing, closed = [], []
    response = raw_response(config, kind)
    if kind == "anthropic":

        class Manager:
            async def __aenter__(self):
                outgoing.append(True)
                reject_sqlite_settlement(store, True)
                return self

            async def get_final_message(self):
                return response

            async def __aexit__(self, *args):
                closed.append(True)

        with billing_scope(identity), pytest.raises(PlanAccessError) as caught:
            async with metrics.PlanAnthropicStream(
                Manager(), config=config, body=body, endpoint=config.base_url
            ) as stream:
                await stream.get_final_message()
    else:

        async def chunks():
            try:
                yield (
                    response if kind == "chat" else NS(type="response.completed", response=response)
                )
            finally:
                closed.append(True)

        async def create(**kwargs):
            outgoing.append(True)
            reject_sqlite_settlement(store, True)
            return chunks()

        with billing_scope(identity):
            stream = await metrics.plan_physical_call(
                create,
                config=config,
                kind=kind,
                endpoint=config.base_url,
                body={**body, "stream": True},
            )
            with pytest.raises(PlanAccessError) as caught:
                try:
                    async for chunk in stream:
                        pass
                finally:
                    await stream.close()
    assert len(outgoing) == len(closed) == 1
    assert caught.value.code == "ledger_unavailable"
    assert "fixture settlement write rejected" in str(caught.value.__cause__)
    assert "fixture reconciliation write rejected" in str(
        caught.value.reconciliation_error.__cause__
    )
    assert int(store.settlement(identity.operation_id, identity.account_id)["held_units"]) > 0


@pytest.mark.asyncio
async def test_raw_cost_exceeding_bound_keeps_hold_disables_meter_and_preserves_text(wired):
    store, configs, identity = wired
    config = configs["openai"]
    response = raw_response(config, "chat")
    response.usage.update(completion_tokens=300000, total_tokens=300100)
    outgoing = []

    async def create(**body):
        outgoing.append(body)
        return response

    with billing_scope(identity), pytest.raises(PlanAccessError) as caught:
        await metrics.plan_physical_call(
            create,
            config=config,
            kind="chat",
            endpoint=config.base_url,
            body={"model": config.model, "max_tokens": 50},
        )
    assert caught.value.code == "upper_bound_exceeded" and caught.value.partial_text == "ok"
    receipt = store.settlement(identity.operation_id, identity.account_id)
    assert len(outgoing) == 1 and receipt["state"] == "pending_reconciliation"
    assert int(receipt["held_units"]) > 0 and int(receipt["consumed_units"]) == 0
    with pytest.raises(PlanAccessError) as disabled:
        store.model_rate(identity.account_id, "openai", "model")
    assert disabled.value.code == "meter_disabled"


@pytest.mark.asyncio
async def test_anthropic_stream_reserves_before_manager_enter_and_settles_final(wired, monkeypatch):
    import anthropic

    from deeptutor.services.llm.provider_core.anthropic_provider import AnthropicProvider

    store, configs, identity = wired
    config = configs["anthropic"]
    events = []

    class Manager:
        async def __aenter__(self):
            assert (
                store.settlement(identity.operation_id, "student")["attempts"][0]["status"]
                == "dispatching"
            )
            events.append("sent")
            return self

        async def __aexit__(self, *args):
            events.append("closed")

        def __aiter__(self):
            # 官方 v1.7.5 起必须读到 message_stop 才取最终消息
            async def stream_events():
                yield NS(type="message_stop")

            return stream_events()

        async def get_final_message(self):
            return raw_response(config, "anthropic")

    monkeypatch.setattr(
        anthropic,
        "AsyncAnthropic",
        lambda **kwargs: NS(messages=NS(stream=lambda **kwargs: Manager())),
    )
    provider = AnthropicProvider(
        api_key="fake-key", api_base=config.base_url, default_model=config.model
    )
    provider._billing_config = config
    with billing_scope(identity):
        result = await provider.chat_stream(
            messages=[{"role": "user", "content": "test"}], max_tokens=50
        )
    assert result.content == "ok" and events == ["sent", "closed"]
    assert store.settlement(identity.operation_id, "student")["attempts"][0]["status"] == "settled"


@pytest.mark.asyncio
async def test_agentic_sdk_clients_meter_each_key_rotation_and_disable_sdk_retries(
    wired, monkeypatch
):
    from deeptutor.runtime.agentic import client as module
    from deeptutor.services.llm.config import reset_scoped_llm_config, set_scoped_llm_config

    store, configs, identity = wired
    config = configs["openai"].model_copy({"api_key": ["key1", "key2"]})
    configs["openai"] = config
    built, sent = [], []

    class Rejected(Exception):
        status_code = 429

    class SDK:
        def __init__(self, **kwargs):
            built.append(kwargs)
            self.key = kwargs["api_key"]
            self.chat = NS(completions=NS(create=self.create))

        async def create(self, **body):
            sent.append(self.key)
            if len(sent) == 1:
                raise Rejected()
            return raw_response(config, "chat")

    monkeypatch.setattr(module, "AsyncOpenAI", SDK)
    token = set_scoped_llm_config(config)
    try:
        client = module._build_openai_client(
            module.LLMClientConfig(
                binding="openai",
                model=config.model,
                api_key=config.api_key,
                base_url=config.base_url,
            ),
            disable_ssl_verify=False,
        )
        with billing_scope(identity):
            await client.chat.completions.create(
                model=config.model, messages=[{"role": "user", "content": "test"}], max_tokens=50
            )
    finally:
        reset_scoped_llm_config(token)
    assert [b["max_retries"] for b in built] == [0, 0]
    assert len(set(sent)) == 2
    assert [
        a["status"] for a in store.settlement(identity.operation_id, "student")["attempts"]
    ] == ["released", "settled"]


@pytest.mark.asyncio
async def test_admission_change_gets_new_unsent_attempt_and_only_dispatches_once(
    wired, monkeypatch
):
    store, configs, identity = wired
    config = configs["openai"]
    original = store.mark_sent
    checked, sent = [], []

    def changed(attempt_id, fence):
        checked.append(attempt_id)
        if len(checked) == 1:
            store.release_unsent(attempt_id, fence)
            raise PlanAccessError("admission_changed", "fixture changed admission")
        return original(attempt_id, fence)

    monkeypatch.setattr(store, "mark_sent", changed)

    async def create(**body):
        sent.append(body)
        return raw_response(config, "chat")

    with billing_scope(identity):
        await metrics.plan_physical_call(
            create,
            config=config,
            kind="chat",
            endpoint=config.base_url,
            body={"model": config.model, "max_tokens": 50},
        )
    assert len(sent) == 1 and len(set(checked)) == 2
    assert [
        a["status"] for a in store.settlement(identity.operation_id, "student")["attempts"]
    ] == ["released", "settled"]


@pytest.mark.asyncio
async def test_cancelled_dispatch_remains_pending(wired):
    import asyncio

    store, configs, identity = wired
    config = configs["openai"]

    async def create(**body):
        raise asyncio.CancelledError()

    with billing_scope(identity), pytest.raises(asyncio.CancelledError):
        await metrics.plan_physical_call(
            create,
            config=config,
            kind="chat",
            endpoint=config.base_url,
            body={"model": config.model, "max_tokens": 50},
        )
    assert store.settlement(identity.operation_id, "student")["state"] == "pending_reconciliation"
    assert int(store.settlement(identity.operation_id, "student")["held_units"]) > 0


@pytest.mark.asyncio
async def test_budget_admission_denial_does_not_send_or_create_attempt(wired):
    store, configs, identity = wired
    config = configs["openai"]
    store.reserve_attempt(identity, "openai", "model", 9900000, "openai_text_v1")

    async def create(**body):
        pytest.fail("Quota-denied transport must never send")

    with billing_scope(identity), pytest.raises(PlanAccessError) as caught:
        await metrics.plan_physical_call(
            create,
            config=config,
            kind="chat",
            endpoint=config.base_url,
            body={"model": config.model, "max_tokens": 50},
        )
    assert caught.value.code == "admission_insufficient"
    assert len(store.settlement(identity.operation_id, "student")["attempts"]) == 1


def test_unbound_key_override_cannot_inherit_a_legitimate_payer(wired):
    from deeptutor.services.llm.config import reset_scoped_llm_config, set_scoped_llm_config

    store, configs, identity = wired
    config = configs["openai"]
    token = set_scoped_llm_config(config)
    try:
        bad = config.model_copy({"profile_id": "", "model_id": "", "api_key": "untrusted-key"})
        with billing_scope(identity), pytest.raises(PlanAccessError):
            metrics.begin_plan_attempt(
                bad, "chat", {"model": config.model, "max_tokens": 50}, config.base_url
            )
    finally:
        reset_scoped_llm_config(token)
    assert store.settlement(identity.operation_id, "student")["attempts"] == []


@pytest.mark.asyncio
async def test_raw_token_cap_overrun_disables_meter_even_when_cost_is_below_hold(wired):
    store, configs, identity = wired
    config = configs["openai"]
    response = raw_response(config, "chat")
    response.usage.update(completion_tokens=60, total_tokens=160)

    async def create(**body):
        return response

    with billing_scope(identity):
        await metrics.plan_physical_call(
            create,
            config=config,
            kind="chat",
            endpoint=config.base_url,
            body={"model": config.model, "max_tokens": 50},
        )
    assert store.settlement(identity.operation_id, "student")["state"] == "pending_reconciliation"
    with pytest.raises(PlanAccessError) as caught:
        store.model_rate("student", "openai", "model")
    assert caught.value.code == "meter_disabled"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "unknown_first,quota_points,next_budget,error_code",
    [
        (False, "10", 2048, None),
        (False, "0.387", 2048, "admission_insufficient"),
        # 官方 v1.7.5 起先按模型输出上限把 16385 截到 16384，再按截后的上界预占
        (False, "10", 16385, None),
        (True, "10", 2048, None),
        (True, "0.7", 2048, "admission_insufficient"),
        (True, "10", 16385, None),
    ],
)
async def test_reasoning_recovery_rechecks_real_ledger_before_each_physical_send(
    wired, monkeypatch, unknown_first, quota_points, next_budget, error_code
):
    from deeptutor.agents.chat.agentic_pipeline import AgenticChatPipeline
    from deeptutor.agents.loop import pipeline as pipeline_module
    from deeptutor.agents.loop.agent_loop import AgentLoop
    from deeptutor.agents.loop.loop_host import AgentLoopHost
    from deeptutor.agents.loop.loop_state import AgentLoopState
    from deeptutor.core.context import UnifiedContext
    from deeptutor.runtime.agentic import client as client_module
    from deeptutor.runtime.stream_bus import StreamBus
    from deeptutor.services.llm.config import reset_scoped_llm_config, set_scoped_llm_config
    from deeptutor.services.llm.output_limits import cap_output_tokens

    store, configs, identity = wired
    config = configs["openai"]
    sent = []

    async def create(**body):
        attempts = store.settlement(identity.operation_id, identity.account_id)["attempts"]
        assert attempts[-1]["status"] == "dispatching"
        sent.append(body)
        first = len(sent) == 1
        usage = (
            None
            if first and unknown_first
            else {
                "prompt_tokens": 100,
                "completion_tokens": 1024 if first else 10,
                "total_tokens": 1124 if first else 110,
                "prompt_tokens_details": {"cached_tokens": 0},
                "completion_tokens_details": {"reasoning_tokens": 0},
            }
        )

        async def chunks():
            # Only the reasoning-only stream shape is simulated; physical admission,
            # strict raw usage normalization and SQLite reserve/settlement are real.
            yield NS(
                model=config.model,
                choices=[
                    NS(
                        delta=NS(
                            content=None if first else "Recovered answer",
                            reasoning_content="private" if first else None,
                            tool_calls=None,
                        ),
                        finish_reason="length" if first else "stop",
                    )
                ],
                usage=usage,
            )

        return chunks()

    monkeypatch.setattr(
        client_module, "AsyncOpenAI", lambda **kwargs: NS(chat=NS(completions=NS(create=create)))
    )
    monkeypatch.setattr(
        pipeline_module,
        "get_chat_params",
        lambda: {
            "responding": {"max_tokens": 1024},
            "reasoning_budget_recovery": {
                "strategy": "increase_output_budget",
                "max_tokens": next_budget,
            },
        },
    )
    token = set_scoped_llm_config(config)
    try:
        pipeline = AgenticChatPipeline(language="en")
        client = client_module._build_openai_client(
            pipeline._client_config, disable_ssl_verify=False
        )
        context = UnifiedContext(session_id="recovery", user_message="Solve")
        loop = AgentLoop(
            pipeline=pipeline,
            context=context,
            stream=StreamBus(),
            client=client,
            enabled_tools=[],
            tool_schemas=None,
        )
        host = AgentLoopHost(loop, [{"role": "user", "content": "Solve"}], AgentLoopState(), 0)
        with billing_scope(identity):
            result = await host.call_round(settling=False, first=True)
            assert result["reasoningBudgetExhausted"]
            before = store.settlement(identity.operation_id, identity.account_id)
            await host.continue_truncated()
            if error_code:
                with pytest.raises(PlanAccessError) as caught:
                    await host.call_round(settling=False, first=False)
                assert caught.value.code == error_code
            else:
                await host.call_round(settling=False, first=False)
                assert host.result.visible_text == "Recovered answer"
    finally:
        reset_scoped_llm_config(token)

    assert [body.get("max_completion_tokens", body.get("max_tokens")) for body in sent] == (
        [1024] if error_code else [1024, cap_output_tokens(next_budget, model=config.model)]
    )
    after = store.settlement(identity.operation_id, identity.account_id)
    assert after["attempts"][0] == before["attempts"][0]
    expected_statuses = ["pending_reconciliation" if unknown_first else "settled"]
    if not error_code:
        expected_statuses.append("settled")
    assert [attempt["status"] for attempt in after["attempts"]] == expected_statuses
    rates = store.model_rate("student", "openai", "model")["rates"]
    expected_bounds = [
        metrics.plan_request_bound(config, "openai_text_v1", "chat", body, rates) for body in sent
    ]
    assert [int(attempt["upper_bound_units"]) for attempt in after["attempts"]] == expected_bounds
    assert int(after["held_units"]) == (expected_bounds[0] if unknown_first else 0)
    assert len({attempt["attempt_id"] for attempt in after["attempts"]}) == len(sent)
    assert pipeline.loop_max_tokens == 1024
    if not error_code:
        assert expected_bounds[1] > expected_bounds[0]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "provider_name",
    ["openai_codex", "codebuddy", "codebuddy_http", "github_copilot", "claude_code"],
)
async def test_unmetered_native_paths_deny_student_before_credentials_or_sdk(
    wired, monkeypatch, provider_name
):
    from deeptutor.services.llm.provider_core import claude_code_provider
    from deeptutor.services.llm.provider_core.codebuddy_http_provider import CodeBuddyHTTPProvider
    from deeptutor.services.llm.provider_core.codebuddy_provider import CodeBuddyProvider
    from deeptutor.services.llm.provider_core.github_copilot_provider import GitHubCopilotProvider
    from deeptutor.services.llm.provider_core.openai_codex_provider import OpenAICodexProvider

    _, _, identity = wired
    cls = {
        "openai_codex": OpenAICodexProvider,
        "codebuddy": CodeBuddyProvider,
        "codebuddy_http": CodeBuddyHTTPProvider,
        "github_copilot": GitHubCopilotProvider,
        "claude_code": claude_code_provider.ClaudeCodeProvider,
    }[provider_name]
    provider = object.__new__(cls)
    provider.default_model = "unmetered"
    provider.api_key = "fake-key"

    async def forbidden(*args, **kwargs):
        pytest.fail("Denied native path must not read or refresh provider credentials")

    for method in ("_ensure_api_key", "_ensure_auth", "_load_token"):
        if hasattr(cls, method):
            monkeypatch.setattr(provider, method, forbidden)
    monkeypatch.setattr(
        claude_code_provider, "_load_sdk", lambda: pytest.fail("Denied path loaded Claude SDK")
    )
    with billing_scope(identity), pytest.raises(PlanAccessError) as caught:
        await provider.chat(messages=[{"role": "user", "content": "test"}])
    assert caught.value.code == "unmetered_path"


@pytest.fixture
def pipeline_kwargs_seam(tmp_path):
    from deeptutor.agents.loop.pipeline import AgenticLoopPipeline
    from deeptutor.core.context import UnifiedContext, WorkspaceRuntimeContext

    pipeline = AgenticLoopPipeline.__new__(AgenticLoopPipeline)
    context = UnifiedContext(
        user_message="保留题目上下文", session_id="seam-session", language="zh"
    )
    context.runtime.workspace = WorkspaceRuntimeContext(
        root=str(tmp_path), output_dir=str(tmp_path / "output")
    )
    return pipeline, context


def test_kb_files_language_injection_has_no_cron_owner(pipeline_kwargs_seam):
    pipeline, context = pipeline_kwargs_seam
    kwargs = pipeline._augment_tool_kwargs("kb_files", {"query": "report"}, context)
    assert kwargs == {"query": "report", "language": "zh"}


@pytest.mark.parametrize("source", ["partner", "chat"])
def test_cron_owner_uses_student_billing_in_admin_resource_scope(pipeline_kwargs_seam, source):
    from deeptutor.multi_user.paths import local_admin_user, user_context

    pipeline, context = pipeline_kwargs_seam
    context.metadata.update(
        source=source,
        partner_id="admin-owned",
        channel="telegram",
        chat_id="42",
        account_id="local-admin",
        is_admin=True,
    )
    identity = BillingIdentity("student", "cron-student", "cron-fence", "offline_fixture")
    with user_context(local_admin_user()), billing_scope(identity):
        kwargs = pipeline._augment_tool_kwargs("cron", {"action": "schedule"}, context)
    owner = kwargs["_cron_owner"]
    assert owner["user_id"] == "student"
    assert owner["is_admin"] is False
    assert owner["kind"] == source
    assert owner["language"] == "zh"
    if source == "partner":
        assert owner["partner_id"] == "admin-owned"


def test_cron_kwargs_without_billing_fail_closed(pipeline_kwargs_seam):
    pipeline, context = pipeline_kwargs_seam
    with pytest.raises(PlanAccessError) as error:
        pipeline._augment_tool_kwargs("cron", {"action": "schedule"}, context)
    assert error.value.code == "billing_identity_missing"


@pytest.mark.parametrize("name", ["reason", "brainstorm"])
@pytest.mark.parametrize("explicit_context", [None, "已提供上下文"])
def test_reason_and_brainstorm_keep_context_and_language(
    pipeline_kwargs_seam, name, explicit_context
):
    pipeline, context = pipeline_kwargs_seam
    args = {"context": explicit_context} if explicit_context else {}
    kwargs = pipeline._augment_tool_kwargs(name, args, context)
    assert kwargs["_language"] == "zh"
    assert kwargs["context"] == (explicit_context or context.user_message)


def test_a_non_ledger_failure_after_reservation_releases_the_unsent_hold(wired, monkeypatch):
    """预占之后、发送之前遇到读目录失败等非账本异常，占用必须释放，而不是永久冻结。"""
    store, configs, identity = wired
    config = configs["openai"]
    calls = {"count": 0}
    real = metrics._assert_frozen_binding

    def flaky(*args, **kwargs):
        calls["count"] += 1
        if calls["count"] == 2:  # 第 1 次在预占前，第 2 次在预占后
            raise OSError("catalog file is locked")
        return real(*args, **kwargs)

    monkeypatch.setattr(metrics, "_assert_frozen_binding", flaky)
    body = {"model": config.model, "max_tokens": 50}
    with billing_scope(identity), pytest.raises(OSError):
        metrics.begin_plan_attempt(config, "chat", body, config.base_url)

    settlement = store.settlement(identity.operation_id, identity.account_id)
    assert [attempt["status"] for attempt in settlement["attempts"]] == ["released"]
    assert settlement["held_units"] == "0"
    assert store.snapshot(identity.account_id)["totals"]["held_units"] == "0"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "status,expected", [(400, "released"), (529, "released"), (504, "pending")]
)
async def test_anthropic_stream_http_error_releases_like_openai(wired, status, expected):
    """Anthropic 流式在 manager enter 时被明确拒绝：与 OpenAI 一样释放预占；超时类状态仍挂起。"""
    store, configs, identity = wired
    config = configs["anthropic"]

    class Rejected(Exception):
        status_code = status

    class Manager:
        async def __aenter__(self):
            raise Rejected(str(status))

        async def __aexit__(self, *args):
            return None

    with billing_scope(identity), pytest.raises(Rejected):
        async with metrics.PlanAnthropicStream(
            Manager(),
            config=config,
            body={"model": config.model, "max_tokens": 50},
            endpoint=config.base_url,
        ):
            pass
    (attempt,) = store.settlement(identity.operation_id, "student")["attempts"]
    held = store.snapshot("student")["totals"]["held_units"]
    if expected == "released":
        assert attempt["status"] == "released" and held == "0"
    else:
        assert attempt["status"] == "pending_reconciliation" and int(held) > 0
