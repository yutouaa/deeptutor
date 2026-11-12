"""task_model_agent binds an agent to the Settings task model, or returns None."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from deeptutor.services.config import model_catalog, provider_runtime
from deeptutor.services.llm.config import LLMConfig, get_llm_config
from deeptutor.services.model_selection import runtime, tasks
from deeptutor.services.model_selection.task_agent import task_model_agent
from deeptutor.services.plans.access import BillingIdentity, PlanAccessError, billing_scope


@pytest.fixture(autouse=True)
def maintenance_payer(monkeypatch):
    from deeptutor.services.plans import access

    monkeypatch.setattr(access, "require_billing_account_active", lambda identity: None)
    with billing_scope(BillingIdentity("admin", "task-test", "execution", "offline", True)):
        yield


class _Agent:
    def __init__(self, *, api_key, base_url, api_version) -> None:
        self.api_key, self.base_url, self.api_version = api_key, base_url, api_version
        self.model, self.binding = "main-model", "openai"
        self.calls: list[dict] = []
        self.config_at_construction = get_llm_config()

    async def stream_llm(self, *args, reasoning_effort=None, **kwargs):
        self.calls.append({
            "reasoning_effort": reasoning_effort, "config": get_llm_config(), **kwargs,
        })
        yield "stream"


def _patch(monkeypatch, *, configured: bool, effort: str | None = None) -> None:
    monkeypatch.setattr(
        model_catalog, "get_model_catalog_service", lambda: SimpleNamespace(load=lambda: {})
    )
    monkeypatch.setattr(tasks, "catalog_for_task", lambda catalog, kind: catalog)
    monkeypatch.setattr(tasks, "task_service_configured", lambda catalog: configured)
    monkeypatch.setattr(provider_runtime, "resolve_llm_runtime_config", lambda c, service_name: c)
    monkeypatch.setattr(
        runtime,
        "llm_config_from_resolved",
        lambda resolved: LLMConfig(
            api_key="k",
            base_url="https://task.example/v1",
            api_version=None,
            model="fast-model",
            binding="zhipu",
            provider_name="zhipu",
            profile_id="task-profile",
            model_id="task-model",
            extra_headers={"X-Task-Test": "offline"},
            wire_api="responses",
            reasoning_effort=effort,
        ),
    )


def test_returns_none_without_a_task_model(monkeypatch) -> None:
    _patch(monkeypatch, configured=False)
    assert task_model_agent(_Agent) is None


@pytest.mark.asyncio
async def test_binds_the_task_model(monkeypatch) -> None:
    _patch(monkeypatch, configured=True)
    agent = task_model_agent(_Agent)
    assert agent is not None
    assert (agent.model, agent.binding, agent.base_url) == (
        "fast-model",
        "zhipu",
        "https://task.example/v1",
    )
    assert [chunk async for chunk in agent.stream_llm(user_prompt="x")] == ["stream"]
    assert agent.calls[-1]["reasoning_effort"] is None
    config = agent.calls[-1]["config"]
    assert config is agent.config_at_construction
    assert (config.profile_id, config.model_id, config.wire_api) == (
        "task-profile", "task-model", "responses"
    )
    assert config.extra_headers == {"X-Task-Test": "offline"}


@pytest.mark.asyncio
async def test_applies_the_task_models_reasoning_effort(monkeypatch) -> None:
    _patch(monkeypatch, configured=True, effort="none")
    agent = task_model_agent(_Agent)
    assert [chunk async for chunk in agent.stream_llm(user_prompt="x")] == ["stream"]
    assert agent.calls[-1]["reasoning_effort"] == "none"
    assert [
        chunk async for chunk in agent.stream_llm(user_prompt="x", reasoning_effort="high")
    ] == ["stream"]
    assert agent.calls[-1]["reasoning_effort"] == "high"


def test_resolution_errors_fall_back(monkeypatch) -> None:
    def boom():
        raise RuntimeError("catalog unreadable")

    monkeypatch.setattr(model_catalog, "get_model_catalog_service", boom)
    assert task_model_agent(_Agent) is None


@pytest.mark.parametrize("failure", ["catalog", "permission"])
def test_student_resolution_failure_never_inherits_the_main_model(monkeypatch, failure):
    _patch(monkeypatch, configured=True)
    error = PlanAccessError("model_forbidden", "Denied task model")

    def forbidden(*args, **kwargs):
        if failure == "catalog":
            raise RuntimeError("unavailable catalog")
        raise error

    monkeypatch.setattr(provider_runtime, "resolve_llm_runtime_config", forbidden)
    with billing_scope(BillingIdentity("student", "task-test", "execution", "offline")):
        with pytest.raises(PlanAccessError) as caught:
            task_model_agent(lambda **kwargs: pytest.fail("Denied task must not construct an agent"))
    if failure == "permission":
        assert caught.value is error
    else:
        assert caught.value.code == "task_model_unavailable"


@pytest.mark.asyncio
async def test_task_agent_rechecks_payer_and_plan_at_iteration_and_restores_scope(monkeypatch):
    from deeptutor.multi_user import model_access
    from deeptutor.services.llm import config as config_module

    _patch(monkeypatch, configured=True)
    seen_accounts = []
    allowed = True

    def options(account):
        seen_accounts.append(account)
        return {"llm": [
            {"available": True, "profile_id": "task-profile", "model_id": "task-model"}
        ] if allowed else []}

    monkeypatch.setattr(model_access, "redacted_model_access", options)
    monkeypatch.setattr(model_access, "get_current_user", lambda: pytest.fail("Use the trusted payer"))
    main = LLMConfig(model="main-model", api_key="offline")
    token = config_module.set_scoped_llm_config(main)
    student = BillingIdentity("student", "task-test", "execution", "offline")
    try:
        with billing_scope(student):
            agent = task_model_agent(_Agent)
            assert get_llm_config() is main
            assert [chunk async for chunk in agent.stream_llm()] == ["stream"]
            assert get_llm_config() is main
            allowed = False
            with pytest.raises(PlanAccessError) as caught:
                await anext(agent.stream_llm())
            assert caught.value.code == "model_forbidden"
        with billing_scope(BillingIdentity("other", "other-op", "other-exec", "offline")):
            with pytest.raises(PlanAccessError) as caught:
                await anext(agent.stream_llm())
            assert caught.value.code == "billing_identity_changed"
        assert len(agent.calls) == 1
        assert set(seen_accounts) == {"student"}
        assert get_llm_config() is main
    finally:
        config_module.reset_scoped_llm_config(token)


def test_task_agent_requires_a_trusted_identity_before_catalog_or_factory(monkeypatch):
    from deeptutor.services.plans import access

    monkeypatch.setattr(access, "current_billing_identity", lambda: None)
    monkeypatch.setattr(model_catalog, "get_model_catalog_service", lambda: pytest.fail("No payer"))
    with pytest.raises(PlanAccessError) as caught:
        task_model_agent(_Agent)
    assert caught.value.code == "billing_identity_missing"


@pytest.mark.asyncio
@pytest.mark.parametrize("ending", ["close", "failure"])
async def test_task_agent_restores_outer_config_after_stream_close_or_failure(monkeypatch, ending):
    from deeptutor.services.llm import config as config_module
    from deeptutor.services.plans.access import current_billing_identity

    _patch(monkeypatch, configured=True)
    seen = []

    class InterruptedAgent(_Agent):
        async def stream_llm(self, *args, reasoning_effort=None, **kwargs):
            try:
                seen.append(current_billing_identity().operation_id)
                assert get_llm_config().profile_id == "task-profile"
                yield "partial"
                raise RuntimeError("offline stream failure")
            finally:
                seen.append("closed")

    main = LLMConfig(model="main-model", api_key="offline")
    token = config_module.set_scoped_llm_config(main)
    try:
        agent = task_model_agent(InterruptedAgent)
        # The same account may start a new operation; do not restore its old payer fence.
        with billing_scope(BillingIdentity("admin", "new-operation", "new-run", "offline", True)):
            stream = agent.stream_llm()
            assert await anext(stream) == "partial"
            if ending == "close":
                await stream.aclose()
            else:
                with pytest.raises(RuntimeError, match="offline stream failure"):
                    await anext(stream)
            assert current_billing_identity().operation_id == "new-operation"
            assert get_llm_config() is main
    finally:
        config_module.reset_scoped_llm_config(token)
    assert seen == ["new-operation", "closed"]
