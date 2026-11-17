"""v1.7.3 SDK replay、套餐计量和内部工具参数的离线融合回归。"""

import asyncio
from copy import deepcopy
import json
from types import SimpleNamespace as NS

import pytest

from deeptutor.core.context import UnifiedContext
from deeptutor.core.tool_protocol import TOOL_EVENT_PROJECTION
from deeptutor.runtime.agentic import client as agentic_client
from deeptutor.runtime.agentic.tool_dispatch import _prepare_tool_args, dispatch_tool_calls
from deeptutor.runtime.stream_bus import StreamBus
from deeptutor.services.llm import metrics


def _history():
    return [
        {"role": "user", "content": "Question", "_private": "never on wire"},
        {
            "role": "assistant",
            "content": "Answer",
            "_provider_response_state": {"reasoning_content": "original reasoning"},
            "_private": "never on wire",
        },
    ]


@pytest.mark.asyncio
@pytest.mark.parametrize("binding", ["custom", "azure_openai"])
async def test_chat_sanitizer_precedes_metering_and_keeps_wrapper_idempotent(monkeypatch, binding):
    timeline = []
    captured = {}

    async def create(**body):
        timeline.append("wire")
        captured["wire"] = deepcopy(body)
        return "ok"

    async def physical(create, *, config, kind, endpoint, body):
        timeline.append("meter")
        captured["meter"] = deepcopy(body)
        return await create(**body)

    def sdk(**kwargs):
        captured["sdk"] = kwargs
        return NS(chat=NS(completions=NS(create=create)))

    monkeypatch.setattr(agentic_client, "AsyncOpenAI", sdk)
    monkeypatch.setattr(agentic_client, "AsyncAzureOpenAI", sdk)
    monkeypatch.setattr(metrics, "plan_physical_call", physical)
    config = agentic_client.LLMClientConfig(
        binding=binding,
        model="fixture",
        api_key="fixture-key",
        base_url="https://fixture.example/v1",
        api_version="2024-10-21" if binding == "azure_openai" else None,
    )
    client = agentic_client._build_openai_client(config, disable_ssl_verify=False)
    wrapped = client.chat.completions.create
    assert getattr(wrapped, "_plan_metered", False)
    metrics.instrument_plan_client(client, config=config, endpoint=config.base_url)
    assert client.chat.completions.create is wrapped
    history = _history()
    original = deepcopy(history)
    assert await wrapped(model=config.model, messages=history) == "ok"
    assert timeline == ["meter", "wire"]
    assert captured["meter"] == captured["wire"]
    assert captured["wire"]["messages"] == [
        {"role": "user", "content": "Question"},
        {"role": "assistant", "content": "Answer", "reasoning_content": "original reasoning"},
    ]
    assert history == original
    assert captured["sdk"]["max_retries"] == 0


@pytest.mark.asyncio
async def test_key_rotation_has_one_meter_boundary_for_each_physical_retry(monkeypatch):
    attempts = []
    wires = []

    class Rejected(Exception):
        status_code = 429

    def sdk(**kwargs):
        key = kwargs["api_key"]

        async def create(**body):
            wires.append((key, deepcopy(body)))
            if key == "fixture-a":
                raise Rejected()
            return "ok"

        assert kwargs["max_retries"] == 0
        return NS(chat=NS(completions=NS(create=create)))

    async def physical(create, *, config, kind, endpoint, body):
        attempts.append(config.api_key)
        return await create(**body)

    monkeypatch.setattr(agentic_client, "AsyncOpenAI", sdk)
    monkeypatch.setattr(metrics, "plan_physical_call", physical)
    config = agentic_client.LLMClientConfig(
        binding="custom",
        model="fixture",
        api_key=["fixture-a", "fixture-b"],
        base_url="https://fixture.example/v1",
    )
    client = agentic_client._build_openai_client(config, disable_ssl_verify=False)
    assert await client.chat.completions.create(model=config.model, messages=_history()) == "ok"
    assert attempts == ["fixture-a", "fixture-b"]
    assert [key for key, _ in wires] == attempts
    assert wires[0][1] == wires[1][1]
    assert all("_provider_response_state" not in message for message in wires[0][1]["messages"])


@pytest.mark.asyncio
async def test_rebinding_never_restores_model_forged_runtime_parameters():
    observed = []
    bound = []

    class Registry:
        def resolve_request(self, name, args):
            return name, dict(args)

        async def execute(self, name, **kwargs):
            observed.append(kwargs)
            return {"content": "shown", "success": True}

    registry = Registry()

    def augment(name, args, context):
        bound.append(dict(args))
        return {**args, "_learner_message": context.user_message, "_language": "zh"}

    calls = [{
        "id": "pause",
        "name": "ask_user",
        "arguments": json.dumps({
            "question": "Continue?",
            "_learner_message": "model forgery",
            "_language": "forged",
            "_mastery_source_context": True,
            TOOL_EVENT_PROJECTION: {"arguments": {}},
            "_id": "external-mcp-argument",
        }),
    }]
    context = UnifiedContext(session_id="fixture", user_message="learner words")
    _, originals = _prepare_tool_args(calls, context, augment, registry=registry)
    assert originals == [{"question": "Continue?", "_id": "external-mcp-argument"}]
    bound.clear()
    bus = StreamBus()

    async def drain():
        async for _ in bus.subscribe():
            pass

    consumer = asyncio.create_task(drain())
    await asyncio.sleep(0)
    try:
        await dispatch_tool_calls(
            tool_calls=calls,
            context=context,
            stream=bus,
            source="chat",
            stage="responding",
            iteration_index=0,
            registry=registry,
            kwarg_augmenter=augment,
        )
    finally:
        await bus.close()
        await consumer
    assert len(bound) == 2
    assert bound == originals * 2
    assert len(observed) == 1
    assert observed[0]["_learner_message"] == "learner words"
    assert observed[0]["_language"] == "zh"
    assert "_mastery_source_context" not in observed[0]
    assert TOOL_EVENT_PROJECTION not in observed[0]
    assert observed[0]["_id"] == "external-mcp-argument"
