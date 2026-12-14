"""官方 v1.7.5 的跨模型备用链 × 套餐计费。

额度/套餐拒绝发生在请求出网之前，不是供应商故障：不能换到备用模型，也不能让供应商进入冷却。
真正换到备用模型时，按备用模型自己的目录绑定预占和结算，主候选的密钥和请求头不能带过去。
"""

import asyncio
from types import SimpleNamespace as NS
from typing import Any

import httpx
import pytest

from deeptutor.services.llm import failover
from deeptutor.services.plans.access import PlanAccessError, billing_scope
from tests.services.plans.test_call_wiring import (  # noqa: F401 - 复用计费接线夹具
    raw_response,
    wired,
)


@pytest.fixture(autouse=True)
def _clean_failover_registry():
    failover.REGISTRY.reset()
    yield
    failover.REGISTRY.reset()


def _denied() -> PlanAccessError:
    return PlanAccessError("admission_insufficient", "Not enough points")


@pytest.mark.asyncio
async def test_services_chain_raises_plan_denial_without_switching_or_cooling() -> None:
    primary = failover.Candidate("primary", "m1", None)  # type: ignore[arg-type]
    backup = failover.Candidate("backup", "m2", None)  # type: ignore[arg-type]
    called: list[str] = []
    switches: list[Any] = []

    async def call(candidate: failover.Candidate) -> None:
        called.append(candidate.model_id)
        try:
            raise httpx.ConnectError("earlier transport failure")
        except httpx.ConnectError as exc:
            # 异常链里带着传输错误的拒绝，也不能当成可换家的故障
            raise _denied() from exc

    async def on_switch(report: failover.SwitchReport) -> None:
        switches.append(report)

    with pytest.raises(PlanAccessError):
        await failover.call_with_failover(
            call, owner_id="student", candidates=[primary, backup], on_switch=on_switch
        )
    assert called == ["m1"]
    assert switches == []
    assert failover.REGISTRY.is_available("student", primary)


class _FailingClient:
    def __init__(self, exc: Exception) -> None:
        self.calls = 0
        parent = self

        class _Completions:
            async def create(self, **kwargs: Any) -> Any:
                parent.calls += 1
                raise exc

        self.chat = NS(completions=_Completions())


class _BackupClient:
    def __init__(self) -> None:
        self.calls = 0
        parent = self

        class _Completions:
            async def create(self, **kwargs: Any) -> Any:  # pragma: no cover - 不应被调用
                parent.calls += 1
                raise AssertionError("plan denial must not move the turn to the backup")

        self.chat = NS(completions=_Completions())


class _Registry:
    def deferred_tools(self) -> list[Any]:
        return []

    def build_prompt_text(self, _enabled: Any, **_kwargs: Any) -> str:
        return ""

    def build_openai_schemas(self, _enabled: Any) -> list[Any]:
        return []

    async def execute(self, *_args: Any, **_kwargs: Any) -> Any:  # pragma: no cover
        raise AssertionError("no tool should run")


@pytest.mark.asyncio
async def test_agent_loop_plan_denial_does_not_switch_or_cool_down(tmp_path, monkeypatch) -> None:
    from deeptutor.agents.chat.agentic_pipeline import AgenticChatPipeline
    from deeptutor.core.context import UnifiedContext
    from deeptutor.runtime.agentic.chain_client import ChainClient
    from deeptutor.runtime.stream_bus import StreamBus

    (tmp_path / "data/user/workspace").mkdir(parents=True)
    monkeypatch.setenv("DEEPTUTOR_HOME", str(tmp_path))
    primary = failover.Candidate("primary", "m1", None)  # type: ignore[arg-type]
    backup = failover.Candidate("backup", "m2", None)  # type: ignore[arg-type]
    failing, untouched = _FailingClient(_denied()), _BackupClient()
    client = ChainClient([primary, backup], [failing, untouched], owner_id="student")

    pipeline = AgenticChatPipeline(language="en")
    pipeline.registry = _Registry()
    pipeline._compose_enabled_tools = lambda _context: []  # type: ignore[method-assign]
    pipeline._build_openai_client = lambda: client  # type: ignore[method-assign]

    bus = StreamBus()
    events: list[Any] = []

    async def consume() -> None:
        async for event in bus.subscribe():
            events.append(event)

    consumer = asyncio.create_task(consume())
    with pytest.raises(PlanAccessError):
        await pipeline.run(
            UnifiedContext(session_id="s1", user_message="hi", enabled_tools=[]), bus
        )
    await bus.close()
    await consumer

    assert failing.calls == 1 and untouched.calls == 0
    assert failover.REGISTRY.is_available("student", primary)
    codes = [(getattr(event, "metadata", None) or {}).get("error_code") for event in events]
    assert "provider_failover" not in codes


@pytest.mark.asyncio
async def test_backup_candidate_is_preauthorized_under_its_own_binding(
    wired,  # noqa: F811 - 夹具来自计费接线测试
    monkeypatch,
):
    from deeptutor.runtime.agentic import chain_client as chain_module
    from deeptutor.runtime.agentic import client as client_module
    from deeptutor.runtime.agentic.client import LLMClientConfig

    store, configs, identity = wired
    backup_config = configs["openai"]
    built: list[dict[str, Any]] = []
    sent: list[str] = []

    class SDK:
        def __init__(self, **kwargs: Any) -> None:
            built.append(kwargs)
            self.key = kwargs["api_key"]
            self.chat = NS(completions=NS(create=self.create))

        async def create(self, **body: Any) -> Any:
            sent.append(self.key)
            return raw_response(backup_config, "chat")

    monkeypatch.setattr(client_module, "AsyncOpenAI", SDK)
    # 绕开系统设置读取和连接池缓存，保留真实的套餐插桩
    monkeypatch.setattr(
        chain_module,
        "build_openai_client",
        lambda config: client_module._build_openai_client(config, disable_ssl_verify=False),
    )
    template = LLMClientConfig(
        binding="openai",
        model="primary-model",
        api_key="primary-secret",
        base_url="https://primary.example/v1",
        extra_headers={"X-Primary": "1"},
    )
    primary = failover.Candidate("openai", "primary-model", template)  # type: ignore[arg-type]
    backup = failover.Candidate("openai", "model", backup_config)
    client = chain_module.build_chain_client(
        template, owner_id="student", candidates=[primary, backup]
    )
    assert client.advance() is backup

    with billing_scope(identity):
        await client.chat.completions.create(
            model="primary-model", messages=[{"role": "user", "content": "test"}], max_tokens=50
        )

    assert [kwargs["api_key"] for kwargs in built] == ["primary-secret", "fake-key"]
    assert "X-Primary" not in (built[1].get("default_headers") or {})
    assert sent == ["fake-key"]
    attempts = store.settlement(identity.operation_id, "student")["attempts"]
    assert [attempt["status"] for attempt in attempts] == ["settled"]
