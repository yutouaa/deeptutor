import asyncio
from types import SimpleNamespace as NS

import pytest

from deeptutor.services.llm import metrics
from deeptutor.services.llm.usage_frame import usage_breakdown


def test_provider_cache_dialects():
    assert usage_breakdown(
        {
            "input_tokens": 10,
            "output_tokens": 5,
            "cache_read_input_tokens": 70,
            "cache_creation_input_tokens": 20,
        }
    ) == {
        "prompt_tokens": 100,
        "completion_tokens": 5,
        "total_tokens": 105,
        "cache_read_input_tokens": 70,
        "cache_creation_input_tokens": 20,
    }
    for payload in (
        {
            "prompt_tokens": 100,
            "completion_tokens": 5,
            "prompt_tokens_details": {"cached_tokens": 70},
        },
        {"input_tokens": 100, "output_tokens": 5, "input_tokens_details": NS(cached_tokens=70)},
        {"prompt_tokens": 100, "completion_tokens": 5, "prompt_cache_hit_tokens": 70},
    ):
        result = usage_breakdown(payload)
        assert result["cache_read_input_tokens"] == 70
        assert result["prompt_tokens"] == 100
    assert "cache_read_input_tokens" not in usage_breakdown({"prompt_tokens": 100})
    assert (
        usage_breakdown({"prompt_tokens": 100, "prompt_tokens_details": {"cached_tokens": 0}})[
            "cache_read_input_tokens"
        ]
        == 0
    )


@pytest.mark.parametrize(
    "payload",
    [
        {
            "prompt_tokens": 12000,
            "completion_tokens": 30,
            "prompt_tokens_details": {"cached_tokens": 4000, "cache_write_tokens": 7000},
        },
        NS(
            input_tokens=12000,
            output_tokens=30,
            input_tokens_details=NS(cached_tokens=4000, cache_write_tokens=7000),
        ),
    ],
)
def test_nested_cache_writes_are_included_in_reported_input(payload):
    assert usage_breakdown(payload) == {
        "prompt_tokens": 12000,
        "completion_tokens": 30,
        "total_tokens": 12030,
        "cache_read_input_tokens": 4000,
        "cache_creation_input_tokens": 7000,
    }


def test_reported_zero_cache_writes_are_distinct_from_missing():
    usage = {"prompt_tokens": 100, "cache_read_input_tokens": 60}
    assert "cache_creation_input_tokens" not in usage_breakdown(usage)
    usage["prompt_tokens_details"] = {"cache_write_tokens": 0}
    assert usage_breakdown(usage)["cache_creation_input_tokens"] == 0


@pytest.mark.asyncio
async def test_stream_records_once_and_ignores_usage_trailer_for_generation(monkeypatch):
    now = [0.0]
    monkeypatch.setattr(metrics.time, "perf_counter", lambda: now[0])
    collector = metrics.TurnUsage()
    token = metrics.current_usage.set(collector)
    frame = {
        "prompt_tokens": 100,
        "completion_tokens": 40,
        "prompt_tokens_details": {"cached_tokens": 75},
    }

    async def chunks():
        now[0] = 2
        yield NS(choices=[NS(delta=NS(content="hello"))], usage=None)
        now[0] = 4
        yield NS(choices=[NS(delta=NS(content="world"))], usage=frame)
        now[0] = 8
        yield NS(choices=[], usage=frame)

    async def create(**kwargs):
        return chunks()

    client = NS(chat=NS(completions=NS(create=create)))
    metrics.instrument_client(client, model="m", provider="p")
    try:
        stream = await client.chat.completions.create(stream=True)
        async for _ in stream:
            pass
        await stream.close()
    finally:
        metrics.current_usage.reset(token)
    summary = collector.summary()
    assert summary["total_calls"] == 1
    assert summary["ttft_seconds"] == 2
    assert summary["tokens_per_second"] == 20
    assert summary["cache_hit_rate"] == 0.75
    assert summary["duration_seconds"] == 8


class _PlanStreamAttempt:
    kind = "chat"

    def __init__(self):
        self.finished = False
        self.settled = 0
        self.pending_reasons = []

    def complete(self, response):
        if self.finished:
            return
        metrics.normalize_plan_usage(response.usage, self.kind)
        self.settled += 1
        self.finished = True

    def pending(self, reason):
        if not self.finished:
            self.pending_reasons.append(reason)
            self.finished = True

    def pending_on_error(self, _error, reason):
        self.pending(reason)


def _plan_stream_usage(**overrides):
    usage = {
        "prompt_tokens": 4,
        "completion_tokens": 5,
        "total_tokens": 9,
        "prompt_tokens_details": {"cached_tokens": 1},
        "completion_tokens_details": {"reasoning_tokens": 0},
    }
    usage.update(overrides)
    return usage


async def _consume_plan_stream(usages):
    async def chunks():
        for usage in usages:
            yield NS(choices=[], usage=usage)
        yield NS(choices=[], usage=None, finish_reason="stop")

    attempt = _PlanStreamAttempt()
    stream = metrics.PlanMeteredStream(chunks(), attempt)
    async for _ in stream:
        pass
    return attempt


@pytest.mark.asyncio
async def test_plan_stream_ignores_empty_usage_until_valid_frame():
    attempt = await _consume_plan_stream([{}, _plan_stream_usage()])
    assert attempt.settled == 1
    assert attempt.pending_reasons == []


@pytest.mark.asyncio
async def test_plan_stream_ignores_partial_usage_until_valid_frame():
    attempt = await _consume_plan_stream([{"prompt_tokens": 4}, _plan_stream_usage()])
    assert attempt.settled == 1
    assert attempt.pending_reasons == []


@pytest.mark.asyncio
async def test_plan_stream_keeps_invalid_reasoning_at_done_pending():
    attempt = await _consume_plan_stream(
        [
            _plan_stream_usage(
                completion_tokens_details={"reasoning_tokens": 1},
            )
        ]
    )
    assert attempt.settled == 0
    assert attempt.pending_reasons == ["stream_ended_without_raw_usage"]


@pytest.mark.asyncio
async def test_plan_stream_valid_usage_then_done_settles_once():
    attempt = await _consume_plan_stream([_plan_stream_usage(), _plan_stream_usage()])
    assert attempt.settled == 1
    assert attempt.pending_reasons == []


@pytest.mark.parametrize(
    "alias",
    [
        "cache_read_input_tokens",
        "prompt_cache_hit_tokens",
        "reasoning_tokens",
    ],
)
def test_plan_usage_rejects_noncanonical_top_level_aliases(alias):
    raw = _plan_stream_usage(**{alias: 1})
    with pytest.raises(ValueError, match="Non-canonical"):
        metrics.normalize_plan_usage(raw, "chat")


def test_plan_usage_rejects_noncanonical_nested_cache_alias_even_when_matching():
    raw = _plan_stream_usage(
        prompt_tokens_details={"cached_tokens": 1, "prompt_cache_hit_tokens": 1}
    )
    with pytest.raises(ValueError, match="Non-canonical"):
        metrics.normalize_plan_usage(raw, "chat")


@pytest.mark.parametrize(
    ("kind", "usage"),
    [
        (
            "chat",
            {
                **_plan_stream_usage(),
                "prompt_tokens_details": {"cached_tokens": 1, "reasoning_tokens": 0},
            },
        ),
        (
            "chat",
            {
                **_plan_stream_usage(),
                "completion_tokens_details": {"reasoning_tokens": 0, "cached_tokens": 0},
            },
        ),
        (
            "responses",
            {
                "input_tokens": 4,
                "output_tokens": 5,
                "total_tokens": 9,
                "input_tokens_details": {"cached_tokens": 1, "reasoning_tokens": 0},
                "output_tokens_details": {"reasoning_tokens": 0},
            },
        ),
        (
            "responses",
            {
                "input_tokens": 4,
                "output_tokens": 5,
                "total_tokens": 9,
                "input_tokens_details": {"cached_tokens": 1},
                "output_tokens_details": {"reasoning_tokens": 0, "cached_tokens": 0},
            },
        ),
    ],
)
def test_plan_usage_rejects_nested_detail_aliases(kind, usage):
    with pytest.raises(ValueError, match="Non-canonical"):
        metrics.normalize_plan_usage(usage, kind)


def test_plan_usage_rejects_noncanonical_anthropic_cache_write_alias():
    raw = {
        "input_tokens": 4,
        "output_tokens": 5,
        "cache_read_input_tokens": 1,
        "cache_creation_input_tokens": 1,
        "cache_write_input_tokens": 1,
    }
    with pytest.raises(ValueError, match="Non-canonical"):
        metrics.normalize_plan_usage(raw, "anthropic")


@pytest.mark.asyncio
async def test_plan_stream_keeps_noncanonical_alias_pending_until_reconciliation():
    attempt = await _consume_plan_stream([_plan_stream_usage(prompt_cache_hit_tokens=1)])
    assert attempt.settled == 0
    assert attempt.pending_reasons == ["stream_ended_without_raw_usage"]


@pytest.mark.asyncio
async def test_collectors_are_isolated_and_nested_instrumentation_does_not_duplicate():
    async def turn(model):
        collector = metrics.TurnUsage()
        token = metrics.current_usage.set(collector)

        async def provider(**kwargs):
            await asyncio.sleep(0)
            return NS(usage={"prompt_tokens": 100, "completion_tokens": 10}, finish_reason="stop")

        async def create(**kwargs):
            return await metrics.measure_provider_call(provider, model=model)

        client = NS(chat=NS(completions=NS(create=create)))
        metrics.instrument_client(client, model=model)
        try:
            await client.chat.completions.create()
        finally:
            metrics.current_usage.reset(token)
        return collector.summary()

    a, b = await asyncio.gather(turn("a"), turn("b"))
    assert a["total_calls"] == b["total_calls"] == 1
    assert a["call_details"][0]["model"] == "a"
    assert b["call_details"][0]["model"] == "b"
    assert a["cache_hit_rate"] is None


def test_cache_rate_is_token_weighted_and_missing_reports_are_not_zero():
    collector = metrics.TurnUsage()
    token = metrics.current_usage.set(collector)
    try:
        for count, read in ((100, 80), (900, 90), (500, None)):
            frame = {"prompt_tokens": count, "completion_tokens": 10}
            if read is not None:
                frame["cache_read_input_tokens"] = read
            metrics.CallMeasurement().finish(NS(usage=frame))
    finally:
        metrics.current_usage.reset(token)
    summary = collector.summary()
    assert summary["cache_hit_rate"] == 0.17
    assert summary["cache_reported_calls"] == 2
    assert summary["ttft_seconds"] is None
    assert summary["tokens_per_second"] is None


def test_cache_only_anthropic_usage_and_malformed_counts():
    assert (
        usage_breakdown({"input_tokens": 0, "output_tokens": 0, "cache_read_input_tokens": 100})[
            "total_tokens"
        ]
        == 100
    )
    assert usage_breakdown({"prompt_tokens": float("inf")}) == {}


@pytest.fixture
def saved_cash_runtime(monkeypatch, tmp_path):
    """Real isolated saved ready versions; all prices/protocols are fixtures."""
    from copy import deepcopy
    from datetime import datetime, timezone
    import json
    from uuid import uuid4

    from deeptutor.multi_user import model_access
    from deeptutor.services.llm.config import LLMConfig
    from deeptutor.services.plans.store import PlanStore

    config = LLMConfig(
        model="gpt-4o-mini-2024-07-18",
        api_key="fixture-not-a-key",
        base_url="https://api.openai.com/v1",
        provider_name="openai",
        binding="openai",
        profile_id="cash-profile",
        model_id="cash-model",
        wire_api="chat_completions",
    )
    # Saved before both live-clock calls and the explicit 2026-10-14 band call.
    store = PlanStore(
        tmp_path / "cash" / "plans.sqlite3",
        clock=lambda: datetime(2026, 10, 1, tzinfo=timezone.utc).timestamp(),
    )
    catalog = {
        "services": {
            "llm": {
                "profiles": [
                    {
                        "id": config.profile_id,
                        "models": [{"id": config.model_id}],
                    }
                ]
            }
        }
    }
    monkeypatch.setattr(metrics, "_catalog_binding", lambda *_: config)
    monkeypatch.setattr(model_access, "admin_catalog", lambda: catalog)
    monkeypatch.setattr("deeptutor.services.plans.store.get_plan_store", lambda: store)
    document = {
        "schema_version": 1,
        "currency": "CNY",
        "unit": "1M_tokens",
        "entries": [
            {
                "provider_name": "openai",
                "profile_id": config.profile_id,
                "model_id": config.model_id,
                "supplier_model": config.model,
                "source_url": "https://fixture.invalid/native-cny",
                "checked_at": "2026-10-01T00:00:00Z",
                "effective_from": "2020-01-01T00:00:00Z",
                "effective_until": None,
                "billing_time_basis": "request_start",
                "billing_time_basis_source": "fixture protocol",
                "pricing": {
                    "kind": "flat",
                    "categories": {
                        "input": {"status": "priced", "price_cny": "0.123456"},
                        "cache_read": {"status": "priced", "price_cny": "0.010001"},
                        "output": {"status": "priced", "price_cny": "0.200000"},
                        "cache_write": {
                            "status": "not_applicable",
                            "contract_evidence": "fixture no write",
                        },
                        "reasoning": {
                            "status": "included",
                            "included_in": "output",
                            "contract_evidence": "fixture subset",
                        },
                    },
                },
            }
        ],
    }

    def save_document(value=None):
        state = store.pricing_state()
        payload = {
            "document": json.dumps(value or document),
            "base_price_version": state["latest_price_version"],
            "expected_revision": state["price_revision"],
        }
        preview = store.pricing_preview(payload)
        assert not preview["blockers"]
        return store.save_price_version(
            "admin",
            {
                **payload,
                "operation_id": uuid4().hex,
                "preview_digest": preview["preview_digest"],
                "save_as": "ready",
            },
        )

    def client(usage=None, *, streaming=False):
        raw_usage = usage or {
            "prompt_tokens": 4,
            "completion_tokens": 5,
            "total_tokens": 9,
            "prompt_tokens_details": {"cached_tokens": 1},
            "completion_tokens_details": {"reasoning_tokens": 2},
        }

        async def chunks():
            yield NS(choices=[NS(delta=NS(content="fixture"))], usage=None)
            yield NS(choices=[], usage=deepcopy(raw_usage))

        async def create(**_):
            if streaming:
                return chunks()
            return NS(model=config.model, usage=deepcopy(raw_usage), finish_reason="stop")

        sdk = NS(base_url=config.base_url, chat=NS(completions=NS(create=create)))
        metrics.instrument_plan_client(sdk, config=config, endpoint=config.base_url)
        return metrics.instrument_client(sdk, model=config.model, provider=config.provider_name)

    return store, config, document, save_document, client


@pytest.mark.asyncio
async def test_saved_ready_cash_source_without_n_reaches_stats_tracker_and_result(
    saved_cash_runtime,
):
    from deeptutor.agents._shared.capability_result import emit_capability_result
    from deeptutor.agents.base_agent import BaseAgent
    from deeptutor.logging.stats.llm_stats import LLMStats
    from deeptutor.runtime.agentic.usage import UsageTracker

    store, config, _, save, client = saved_cash_runtime
    saved = save()
    assert store.pricing_state()["current_conversion_version"] is None
    collector = metrics.TurnUsage()
    token = metrics.current_usage.set(collector)
    try:
        tracker = UsageTracker()
        response = await client().chat.completions.create(model=config.model)
        tracker.add_from_response(response)
        assert tracker.summary()["total_cost_cny"] == "0.000001380369"
        assert collector.summary()["total_cost_cny"] == "0.000001380369"
        call = collector.calls[0]
        assert call["cost_quote"]["price_version"] == saved["version"]
        assert call["cost_quote"]["billable_tokens"] == {
            "input": 3,
            "cache_read": 1,
            "cache_write": 0,
            "output": 5,
            "reasoning": 0,
        }
        stats = LLMStats()
        agent = NS(
            token_tracker=None,
            module_name="fixture",
            agent_name="fixture",
            get_stats=lambda _: stats,
        )
        BaseAgent._track_tokens(agent, config.model, "", "", "", measurements=collector.calls)
        assert stats.get_summary()["total_cost_cny"] == "0.000001380369"
        payloads = []

        async def result(payload, **_):
            payloads.append(payload)

        await emit_capability_result(
            NS(result=result), {"response": "answer"}, source="fixture", usage=tracker
        )
        assert payloads[0]["metadata"]["cost_summary"]["total_cost_cny"] == "0.000001380369"
        assert len(payloads[0]["metadata"]["usage_summary"]["call_details"]) == 1
        from deeptutor.services.llm import usage_ledger

        ledger = usage_ledger.usage_records(0, 9999999999)
        assert ledger[0]["summaries"][0]["total_tokens"] == 9
        raw_ledger = usage_ledger.ledger_path().read_bytes()
        assert b"cost_cny" not in raw_ledger and b"binding_proof" not in raw_ledger
    finally:
        metrics.current_usage.reset(token)


@pytest.mark.asyncio
async def test_cash_source_update_freezes_old_calls_and_mixed_unknown_propagates(
    saved_cash_runtime,
):
    from copy import deepcopy

    store, config, document, save, client = saved_cash_runtime
    old_version = save()["version"]
    collector = metrics.TurnUsage()
    token = metrics.current_usage.set(collector)
    try:
        await client().chat.completions.create(model=config.model)
        next_document = deepcopy(document)
        next_document["entries"][0]["pricing"]["categories"]["output"]["price_cny"] = "2.000000"
        new_version = save(next_document)["version"]
        await client().chat.completions.create(model=config.model)
        assert collector.calls[0]["cost_quote"]["price_version"] == old_version
        assert collector.calls[0]["cost_cny"] == "0.000001380369"
        assert collector.calls[1]["cost_quote"]["price_version"] == new_version
        assert collector.calls[1]["cost_cny"] == "0.000010380369"
        assert collector.summary()["total_cost_cny"] == "0.000011760738"
        unknown = deepcopy(document)
        unknown["entries"][0]["billing_time_basis"] = "provider_billed"
        save(unknown)
        await client().chat.completions.create(model=config.model)
        assert collector.calls[-1]["cost_cny"] is None
        assert collector.summary()["total_cost_cny"] is None
        assert store.pricing_state()["current_conversion_version"] is None
    finally:
        metrics.current_usage.reset(token)


@pytest.mark.asyncio
async def test_saved_explicit_daily_band_and_streaming_native_cash(saved_cash_runtime, monkeypatch):
    from copy import deepcopy
    from datetime import datetime, timezone

    class FrozenDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 10, 14, 19, tzinfo=timezone.utc).astimezone(tz)

    monkeypatch.setattr(metrics, "datetime", FrozenDateTime)
    _, config, document, save, client = saved_cash_runtime
    entry = document["entries"][0]
    categories = entry["pricing"]["categories"]
    discounted = deepcopy(categories)
    discounted["input"]["price_cny"] = "0.010000"
    entry["pricing"] = {
        "kind": "daily_bands",
        "timezone": "Asia/Shanghai",
        "bands": [
            {"start": "00:00", "end": "02:00", "categories": deepcopy(categories)},
            {"start": "02:00", "end": "08:00", "categories": discounted},
            {"start": "08:00", "end": "24:00", "categories": deepcopy(categories)},
        ],
    }
    save()
    collector = metrics.TurnUsage()
    token = metrics.current_usage.set(collector)
    try:
        stream = await client(streaming=True).chat.completions.create(
            model=config.model, stream=True
        )
        async for _ in stream:
            pass
        assert collector.summary()["total_cost_cny"] == "0.000001040001"
        assert collector.calls[0]["cost_quote"]["estimate"]["band"]["start"] == "02:00"
    finally:
        metrics.current_usage.reset(token)


@pytest.mark.asyncio
@pytest.mark.parametrize("role", ["student", "missing"])
async def test_supplier_costs_are_not_in_student_or_unknown_result(
    saved_cash_runtime, monkeypatch, role
):
    import json

    from deeptutor.agents._shared.capability_result import emit_capability_result
    from deeptutor.runtime.agentic.usage import UsageTracker

    _, config, _, save, client = saved_cash_runtime
    save()
    collector = metrics.TurnUsage()
    token = metrics.current_usage.set(collector)
    try:
        tracker = UsageTracker()
        response = await client().chat.completions.create(model=config.model)
        tracker.add_from_response(response)
        assert collector.calls[0]["cost_cny"] == "0.000001380369"
        # An active student wins over the inherited management billing identity.
        monkeypatch.setattr(
            "deeptutor.multi_user.context.get_current_user_or_none",
            lambda: NS(is_admin=False) if role == "student" else None,
        )
        if role == "missing":
            monkeypatch.setattr(
                "deeptutor.services.plans.access.current_billing_identity", lambda: None
            )
        payloads = []

        async def result(payload, **_):
            payloads.append(payload)

        await emit_capability_result(
            NS(result=result), {"response": "answer"}, source="fixture", usage=tracker
        )
        raw = json.dumps(payloads[0], ensure_ascii=False)
        for field in (
            "cost_cny",
            "cost_quote",
            "price_cny",
            "price_version",
            "binding_proof",
            "source_url",
            "points_per_cny",
            "endpoint_fingerprint",
        ):
            assert field not in raw
        assert payloads[0]["metadata"]["cost_summary"]["total_tokens"] == 9
        assert payloads[0]["metadata"]["usage_summary"]["total_calls"] == 1
    finally:
        metrics.current_usage.reset(token)


def test_cash_usage_rejects_conflicting_subsets_and_preserves_known_zero(saved_cash_runtime):
    _, _, document, _, _ = saved_cash_runtime
    categories = document["entries"][0]["pricing"]["categories"]
    raw = {
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "total_tokens": 0,
        "prompt_tokens_details": {"cached_tokens": 0},
        "completion_tokens_details": {"reasoning_tokens": 0},
    }
    assert metrics._cash_usage(raw, "chat", categories) == dict.fromkeys(metrics._CATEGORIES, 0)
    raw["cached_tokens"] = 1
    with pytest.raises(ValueError):
        metrics._cash_usage(raw, "chat", categories)


def test_student_cost_projection_cannot_carry_nested_payloads_in_token_fields(monkeypatch):
    from deeptutor.logging.stats.llm_stats import project_cost_summary

    monkeypatch.setattr(
        "deeptutor.multi_user.context.get_current_user_or_none", lambda: NS(is_admin=False)
    )
    secret = {"source_url": "https://fixture.invalid/private", "points_per_cny": "7"}
    assert project_cost_summary(
        {"total_tokens": secret, "total_calls": 1, "total_cost_cny": "1"}
    ) == {"total_calls": 1}
    assert metrics.project_usage_summary(
        {
            "total_tokens": secret,
            "total_calls": 1,
            "call_details": [{"call_id": "safe", "model": secret, "cost_quote": secret}],
        }
    ) == {"total_calls": 1, "call_details": [{"call_id": "safe"}]}


def test_text_only_accepts_nullable_schema_types_from_real_tools():
    """可空字段在 JSON Schema 里是 type 列表，列表不可哈希，曾导致 TypeError。"""
    from deeptutor.tools.builtin import RAGTool

    metrics._text_only({"type": ["string", "null"]})
    schema = RAGTool().get_definition().to_openai_schema()
    body = {"model": "m", "tools": [schema], "messages": [{"role": "user", "content": "hi"}]}
    metrics._text_only(body)


@pytest.mark.parametrize("kind", [["image", "null"], ["string", "video"], ["file"]])
def test_text_only_still_rejects_unmetered_kinds_inside_type_lists(kind):
    from deeptutor.services.plans.access import PlanAccessError

    with pytest.raises(PlanAccessError):
        metrics._text_only({"type": kind})


class _DrainUpstream:
    """可控的上游流：第二帧要等 gate；usage 在最后一帧。"""

    def __init__(self, gate: asyncio.Event, *, usage=True, fail=False):
        self.gate, self.usage, self.fail = gate, usage, fail
        self.closed = 0

    def __aiter__(self):
        return self._chunks()

    async def _chunks(self):
        yield NS(choices=[1], usage=None)
        await self.gate.wait()
        if self.fail:
            raise RuntimeError("upstream broke")
        yield NS(choices=[2], usage=None)
        if self.usage:
            yield NS(choices=[], usage=_plan_stream_usage())

    async def close(self):
        self.closed += 1


async def _cancel_consumer(stream):
    async def consume():
        async for _ in stream:
            pass

    task = asyncio.create_task(consume())
    await asyncio.sleep(0.05)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task


@pytest.mark.asyncio
async def test_cancelled_stream_is_drained_to_its_final_usage_and_settled():
    """用户点停止后，应读完最终 usage 精确结算，而不是把整块上界冻结成 pending。"""
    gate = asyncio.Event()
    upstream = _DrainUpstream(gate)
    attempt = _PlanStreamAttempt()
    stream = metrics.PlanMeteredStream(upstream, attempt)
    await _cancel_consumer(stream)
    assert attempt.settled == 0 and attempt.pending_reasons == []
    gate.set()
    await asyncio.gather(*metrics._DRAIN_TASKS)
    assert attempt.settled == 1
    assert attempt.pending_reasons == []
    assert upstream.closed == 1


@pytest.mark.asyncio
async def test_cancelled_stream_without_final_usage_stays_pending_after_the_deadline(monkeypatch):
    monkeypatch.setattr(metrics, "_STREAM_DRAIN_SECONDS", 0.05)
    upstream = _DrainUpstream(asyncio.Event())  # gate 永不打开
    attempt = _PlanStreamAttempt()
    stream = metrics.PlanMeteredStream(upstream, attempt)
    await _cancel_consumer(stream)
    await asyncio.gather(*metrics._DRAIN_TASKS)
    assert attempt.settled == 0
    assert attempt.pending_reasons == ["stream_drain_timeout"]
    assert upstream.closed == 1


@pytest.mark.asyncio
async def test_cancelled_stream_that_ends_without_usage_stays_pending():
    gate = asyncio.Event()
    upstream = _DrainUpstream(gate, usage=False)
    attempt = _PlanStreamAttempt()
    stream = metrics.PlanMeteredStream(upstream, attempt)
    await _cancel_consumer(stream)
    gate.set()
    await asyncio.gather(*metrics._DRAIN_TASKS)
    assert attempt.settled == 0
    assert attempt.pending_reasons == ["stream_ended_without_raw_usage"]


@pytest.mark.asyncio
async def test_closing_inside_a_cancelled_task_drains_the_remaining_frames():
    """provider 在 finally 里 close 时，任务正被取消，同样要排空而不是冻结。"""
    gate = asyncio.Event()
    upstream = _DrainUpstream(gate)
    attempt = _PlanStreamAttempt()
    stream = metrics.PlanMeteredStream(upstream, attempt)

    async def consume():
        try:
            await stream.__anext__()
            await asyncio.sleep(30)  # 在回调等其他位置被取消，而不是在读取流时
        finally:
            await stream.close()

    task = asyncio.create_task(consume())
    await asyncio.sleep(0.05)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    gate.set()
    await asyncio.gather(*metrics._DRAIN_TASKS)
    assert attempt.settled == 1 and attempt.pending_reasons == []
    assert upstream.closed == 1


@pytest.mark.asyncio
async def test_an_explicit_close_without_cancellation_still_goes_pending_immediately():
    gate = asyncio.Event()
    gate.set()
    upstream = _DrainUpstream(gate)
    attempt = _PlanStreamAttempt()
    stream = metrics.PlanMeteredStream(upstream, attempt)
    await stream.__anext__()
    await stream.close()
    assert not metrics._DRAIN_TASKS
    assert attempt.pending_reasons == ["stream_closed_without_raw_usage"]
    assert upstream.closed == 1


@pytest.mark.asyncio
async def test_upstream_failure_is_not_drained():
    gate = asyncio.Event()
    gate.set()
    upstream = _DrainUpstream(gate, fail=True)
    attempt = _PlanStreamAttempt()
    stream = metrics.PlanMeteredStream(upstream, attempt)
    with pytest.raises(RuntimeError):
        async for _ in stream:
            pass
    await stream.close()
    assert not metrics._DRAIN_TASKS
    assert attempt.pending_reasons == ["stream_interrupted"]


class _AnthropicAttempt(_PlanStreamAttempt):
    kind = "anthropic"


class _AnthropicMessageStream:
    def __init__(self, gate: asyncio.Event, *, broken=False):
        self.gate, self.broken = gate, broken

    def __aiter__(self):
        return self._events()

    async def _events(self):
        yield NS(type="message_start")
        await self.gate.wait()
        yield NS(type="message_stop")

    async def get_final_message(self):
        if self.broken:
            raise RuntimeError("stream ended without a message")
        return NS(
            model="m",
            usage={
                "input_tokens": 3,
                "output_tokens": 4,
                "cache_read_input_tokens": 0,
                "cache_creation_input_tokens": 0,
            },
        )


class _AnthropicManager:
    def __init__(self):
        self.exits = 0

    async def __aexit__(self, *_args):
        self.exits += 1


async def _cancel_anthropic_consumer(wrapper):
    async def consume():
        try:
            async for _ in wrapper:
                pass
        except asyncio.CancelledError as error:
            await wrapper.__aexit__(type(error), error, None)
            raise

    task = asyncio.create_task(consume())
    await asyncio.sleep(0.05)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task


def _anthropic_wrapper(gate, *, broken=False):
    manager = _AnthropicManager()
    wrapper = metrics.PlanAnthropicStream(manager, config=None, body={}, endpoint="")
    wrapper.attempt = _AnthropicAttempt()
    wrapper.stream = _AnthropicMessageStream(gate, broken=broken)
    return wrapper, manager


@pytest.mark.asyncio
async def test_cancelled_anthropic_stream_is_drained_to_the_final_message():
    gate = asyncio.Event()
    wrapper, manager = _anthropic_wrapper(gate)
    await _cancel_anthropic_consumer(wrapper)
    assert wrapper.attempt.settled == 0 and manager.exits == 0
    gate.set()
    await asyncio.gather(*metrics._DRAIN_TASKS)
    assert wrapper.attempt.settled == 1
    assert wrapper.attempt.pending_reasons == []
    assert manager.exits == 1


@pytest.mark.asyncio
async def test_cancelled_anthropic_stream_without_a_final_message_stays_pending():
    gate = asyncio.Event()
    wrapper, manager = _anthropic_wrapper(gate, broken=True)
    await _cancel_anthropic_consumer(wrapper)
    gate.set()
    await asyncio.gather(*metrics._DRAIN_TASKS)
    assert wrapper.attempt.settled == 0
    assert wrapper.attempt.pending_reasons == ["stream_drain_failed"]
    assert manager.exits == 1


# ── 中转站计量器（new-api / sub2api / 官方直连的 OpenAI 兼容对话）────────────────

_RELAY_ID = "relay_chat_v1:relay-a:flash"
_RELAY_RATES = {"input": 2, "output": 8, "cache_read": 1, "cache_write": 0, "reasoning": 0}


def _relay_config(**overrides):
    values = {
        "provider_name": "deepseek",
        "binding": "deepseek",
        "profile_id": "relay-a",
        "model_id": "flash",
        "model": "deepseek-v4-flash",
        "base_url": "https://relay.example.com/v1",
        "effective_url": None,
        "api_format": "auto",
        "wire_api": "auto",
        "reasoning_effort": "none",
        "context_window": 128000,
        "extra_headers": None,
        "api_version": None,
    }
    values.update(overrides)
    return NS(**values)


def _relay_body(**overrides):
    body = {
        "model": "deepseek-v4-flash",
        "messages": [{"role": "user", "content": "你好"}],
        "max_tokens": 1000,
        "extra_body": {"thinking": {"type": "disabled"}},
    }
    body.update(overrides)
    return body


def _plain_body(**overrides):
    body = _relay_body(model="gpt-4o-mini", **overrides)
    del body["extra_body"]
    return body


def _native_usage(**overrides):
    # DeepSeek 官方响应的形状：顶层命中/未命中，加 OpenAI 风格的明细。
    usage = {
        "prompt_tokens": 7,
        "completion_tokens": 11,
        "total_tokens": 18,
        "prompt_tokens_details": {"cached_tokens": 2},
        "prompt_cache_hit_tokens": 2,
        "prompt_cache_miss_tokens": 5,
    }
    usage.update(overrides)
    return usage


@pytest.mark.parametrize(
    "usage,expected",
    [
        # 2026-11-15 公司网关实测返回的形状（标准 OpenAI 明细，无 DeepSeek 顶层字段）。
        (
            {
                "prompt_tokens": 2821,
                "completion_tokens": 1,
                "total_tokens": 2822,
                "prompt_tokens_details": {"cached_tokens": 2816},
                "completion_tokens_details": {"reasoning_tokens": 0},
            },
            (5, 2816, 1),
        ),
        ({"prompt_tokens": 7, "completion_tokens": 11}, (7, 0, 11)),
        (
            {
                "prompt_tokens": 7,
                "completion_tokens": 11,
                "total_tokens": 18,
                "prompt_tokens_details": None,
                "completion_tokens_details": None,
            },
            (7, 0, 11),
        ),
        (_native_usage(), (5, 2, 11)),
        ({k: v for k, v in _native_usage().items() if k != "prompt_tokens_details"}, (5, 2, 11)),
    ],
)
def test_relay_usage_accepts_the_shapes_relays_send(usage, expected):
    counts = metrics.normalize_plan_usage(usage, "chat", relay=True)
    assert (counts["input"], counts["cache_read"], counts["output"]) == expected
    assert counts["cache_write"] == counts["reasoning"] == 0


@pytest.mark.parametrize(
    "overrides",
    [
        {"prompt_cache_miss_tokens": 4},  # 命中 + 未命中 != prompt_tokens
        {"prompt_tokens_details": {"cached_tokens": 3}},  # 两套缓存字段不一致
        {"prompt_tokens_details": {"cached_tokens": 8}, "prompt_cache_hit_tokens": 8},  # 超过输入
        {"server_tool_use": {"tool_search": 1}},
        {"cache_creation_input_tokens": 3},  # 没有缓存写入费率
        {"claude_cache_creation_5_m_tokens": 3},  # new-api 的缓存写入字段
        {"prompt_tokens_details": {"cached_tokens": 2, "cache_write_tokens": 3}},
        {"total_tokens": 19},
        {"prompt_tokens": "7"},
        {"completion_tokens": None},
    ],
)
def test_inconsistent_relay_usage_never_settles(overrides):
    with pytest.raises(ValueError):
        metrics.normalize_plan_usage(_native_usage(**overrides), "chat", relay=True)
    assert not metrics._has_complete_plan_usage(
        NS(usage=_native_usage(**overrides)), "chat", relay=True
    )


def test_relay_usage_fields_stay_rejected_for_the_fixed_meters():
    with pytest.raises(ValueError, match="Non-canonical"):
        metrics.normalize_plan_usage(_native_usage(), "chat")


def test_relay_bound_reserves_the_declared_window_and_output_cap():
    bound = metrics.plan_request_bound(
        _relay_config(), _RELAY_ID, "chat", _relay_body(), _RELAY_RATES
    )
    assert bound == (128000 * 2 + 1000 * 8 + 999999) // 1000000


@pytest.mark.parametrize(
    "config,body",
    [
        (_relay_config(base_url="https://relay.example.com:8443/api/v1"), _relay_body()),
        (_relay_config(provider_name="custom", binding="custom"), _relay_body()),
        # custom/openai 绑定用顶层 reasoning_effort=none 关闭思考。
        (
            _relay_config(provider_name="custom", binding="custom"),
            {**_plain_body(reasoning_effort="none"), "model": "deepseek-v4-flash"},
        ),
        # 千问风格的关闭思考参数。
        (
            _relay_config(provider_name="custom", binding="custom", model="qwen3.8-flash"),
            _relay_body(model="qwen3.8-flash", extra_body={"enable_thinking": False}),
        ),
        # 不思考的模型不需要关闭思考的参数。
        (
            _relay_config(
                provider_name="openai", binding="openai", model="gpt-4o-mini", reasoning_effort=None
            ),
            _plain_body(),
        ),
    ],
)
def test_relay_meter_accepts_any_https_openai_compatible_chat(config, body):
    assert metrics.plan_request_bound(config, _RELAY_ID, "chat", body, _RELAY_RATES)


@pytest.mark.parametrize(
    "config,body,kind,meter_id",
    [
        (_relay_config(), _relay_body(extra_body={"thinking": {"type": "enabled"}}), "chat", None),
        (_relay_config(), _relay_body(extra_body={"enable_search": True}), "chat", None),
        # DeepSeek 默认思考：线上请求里必须真的带着关闭参数。
        (
            _relay_config(),
            {k: v for k, v in _relay_body().items() if k != "extra_body"},
            "chat",
            None,
        ),
        (_relay_config(), _relay_body(reasoning_effort="high"), "chat", None),
        (_relay_config(), _relay_body(max_tokens=128001), "chat", None),
        (_relay_config(), _relay_body(), "responses", None),
        (_relay_config(wire_api="responses"), _relay_body(), "chat", None),
        (_relay_config(reasoning_effort=None), _relay_body(), "chat", None),
        (_relay_config(reasoning_effort="high"), _relay_body(), "chat", None),
        (_relay_config(context_window=None), _relay_body(), "chat", None),  # 上限必须有人声明
        (_relay_config(context_window="128000"), _relay_body(), "chat", None),
        (_relay_config(base_url="http://relay.example.com/v1"), _relay_body(), "chat", None),
        (_relay_config(base_url="https://key@relay.example.com/v1"), _relay_body(), "chat", None),
        (
            _relay_config(provider_name="anthropic", binding="anthropic"),
            _relay_body(),
            "chat",
            None,
        ),
        (
            _relay_config(provider_name="azure_openai", binding="azure_openai"),
            _relay_body(),
            "chat",
            None,
        ),
        # 带绑定后缀的 id 只对那一个绑定有效。
        (_relay_config(), _relay_body(), "chat", "relay_chat_v1:relay-b:flash"),
    ],
)
def test_relay_meter_refuses_anything_outside_its_contract(config, body, kind, meter_id):
    from deeptutor.services.plans.access import PlanAccessError

    with pytest.raises(PlanAccessError):
        metrics.plan_request_bound(config, meter_id or _RELAY_ID, kind, body, _RELAY_RATES)


# ── 学生拍照传题：中转站计量器放行内联 base64 图片 ───────────────────────────────

_PHOTO = "data:image/jpeg;base64," + "A" * 400


def _image_part(url=_PHOTO, **extra):
    return {"type": "image_url", "image_url": {"url": url, **extra}}


def _photo_body(*parts, role="user", **overrides):
    content = [{"type": "text", "text": "这道题怎么做？"}, *parts]
    return _relay_body(messages=[{"role": role, "content": content}], **overrides)


def test_relay_meter_accepts_inline_photos_without_changing_the_bound():
    text_bound = metrics.plan_request_bound(
        _relay_config(), _RELAY_ID, "chat", _relay_body(), _RELAY_RATES
    )
    photo_bound = metrics.plan_request_bound(
        _relay_config(),
        _RELAY_ID,
        "chat",
        _photo_body(_image_part(), _image_part("data:image/png;base64,iVBORw0KGgo=")),
        _RELAY_RATES,
    )
    # 图片 token 包含在输入里，输入上界仍是声明的 context_window。
    assert photo_bound == text_bound


@pytest.mark.parametrize("detail", ["auto", "low", "high"])
def test_relay_meter_accepts_the_standard_image_detail_levels(detail):
    body = _photo_body(_image_part(detail=detail))
    assert metrics.plan_request_bound(_relay_config(), _RELAY_ID, "chat", body, _RELAY_RATES)


@pytest.mark.parametrize(
    "part",
    [
        _image_part("https://example.com/question.jpg"),  # 外链内容不可控
        _image_part("http://example.com/question.jpg"),
        _image_part("/files/attachments/s/a/q.jpg"),  # 没有解析成 base64 的本地路径
        _image_part("data:image/svg+xml;base64,PHN2Zy8+"),  # 不是栅格图片
        _image_part("data:application/pdf;base64,AAAA"),
        _image_part("data:image/jpeg;base64,AA AA"),  # 带空白，不是规范 base64
        _image_part("data:image/jpeg;base64,"),
        _image_part("data:image/jpeg;charset=utf-8,hello"),
        _image_part(_PHOTO, detail="ultra"),
        _image_part(_PHOTO, extra="x"),
        {"type": "image_url", "image_url": _PHOTO},  # image_url 必须是对象
        {"type": "image_url", "image_url": {"url": _PHOTO}, "extra": 1},
        {"type": "input_image", "image_url": _PHOTO},
        {"type": "input_audio", "input_audio": {"data": "AAAA", "format": "wav"}},
        {"type": "file", "file": {"file_id": "file-1"}},
    ],
)
def test_relay_meter_refuses_images_it_cannot_bound(part):
    from deeptutor.services.plans.access import PlanAccessError

    with pytest.raises(PlanAccessError):
        metrics.plan_request_bound(
            _relay_config(), _RELAY_ID, "chat", _photo_body(part), _RELAY_RATES
        )


@pytest.mark.parametrize("role", ["system", "assistant", "tool"])
def test_relay_meter_only_takes_photos_from_the_user(role):
    from deeptutor.services.plans.access import PlanAccessError

    with pytest.raises(PlanAccessError):
        metrics.plan_request_bound(
            _relay_config(), _RELAY_ID, "chat", _photo_body(_image_part(), role=role), _RELAY_RATES
        )


def test_relay_meter_caps_the_photos_in_one_request():
    from deeptutor.services.plans.access import PlanAccessError

    limit = metrics.RELAY_IMAGE_MAX_COUNT
    assert metrics.plan_request_bound(
        _relay_config(),
        _RELAY_ID,
        "chat",
        _photo_body(*[_image_part() for _ in range(limit)]),
        _RELAY_RATES,
    )
    with pytest.raises(PlanAccessError) as too_many:
        metrics.plan_request_bound(
            _relay_config(),
            _RELAY_ID,
            "chat",
            _photo_body(*[_image_part() for _ in range(limit + 1)]),
            _RELAY_RATES,
        )
    assert too_many.value.code == "image_limit"
    # A student cannot remove photos from the history, so the way out is named.
    assert "新建一个对话" in too_many.value.detail["message"]

    huge = _image_part("data:image/jpeg;base64," + "A" * metrics.RELAY_IMAGE_MAX_BYTES)
    with pytest.raises(PlanAccessError) as too_big:
        metrics.plan_request_bound(
            _relay_config(), _RELAY_ID, "chat", _photo_body(huge), _RELAY_RATES
        )
    assert too_big.value.code == "image_limit"


def test_photo_stays_refused_on_the_fixed_meters_and_other_wire_shapes():
    from deeptutor.services.plans.access import PlanAccessError

    openai_config = NS(
        provider_name="openai",
        binding="openai",
        model="gpt-4o-2024-08-06",
        base_url="https://api.openai.com/v1",
        effective_url=None,
        api_format="auto",
        wire_api="chat",
        reasoning_effort=None,
        context_window=128000,
        extra_headers=None,
        api_version=None,
        profile_id="p",
        model_id="m",
    )
    body = _photo_body(_image_part(), model="gpt-4o-2024-08-06")
    del body["extra_body"]
    with pytest.raises(PlanAccessError):
        metrics.plan_request_bound(openai_config, "openai_text_v1", "chat", body, _RELAY_RATES)

    # Anthropic 形态的图片块在中转站（OpenAI 兼容）上同样不放行。
    anthropic_image = {
        "type": "image",
        "source": {"type": "base64", "media_type": "image/jpeg", "data": "AAAA"},
    }
    with pytest.raises(PlanAccessError):
        metrics.plan_request_bound(
            _relay_config(), _RELAY_ID, "chat", _photo_body(anthropic_image), _RELAY_RATES
        )


def test_a_photo_cannot_hide_other_non_text_content():
    from deeptutor.services.plans.access import PlanAccessError

    body = _photo_body(_image_part(), {"type": "input_audio", "input_audio": {"data": "AAAA"}})
    with pytest.raises(PlanAccessError):
        metrics.plan_request_bound(_relay_config(), _RELAY_ID, "chat", body, _RELAY_RATES)
    # 工具参数里夹带的外链也一样。
    body = _photo_body(_image_part())
    body["tools"] = [
        {
            "type": "function",
            "function": {
                "name": "f",
                "parameters": {"type": "object", "properties": {"u": {"image_url": "x"}}},
            },
        }
    ]
    with pytest.raises(PlanAccessError):
        metrics.plan_request_bound(_relay_config(), _RELAY_ID, "chat", body, _RELAY_RATES)


def test_relay_meter_accepts_real_tool_schemas():
    from deeptutor.tools.builtin import RAGTool

    body = _relay_body(tools=[RAGTool().get_definition().to_openai_schema()], tool_choice="auto")
    assert metrics.plan_request_bound(_relay_config(), _RELAY_ID, "chat", body, _RELAY_RATES)


@pytest.mark.parametrize("binding", ["deepseek", "custom", "openai"])
def test_wire_body_built_by_the_provider_disables_deepseek_thinking(binding):
    """reasoning_effort 设为 none 时，现有请求构造必须发出计量要求的关闭思考参数。"""
    from deeptutor.services.llm.reasoning_params import build_openai_compatible_reasoning_kwargs
    from deeptutor.services.provider_registry import find_by_name

    kwargs = build_openai_compatible_reasoning_kwargs(
        spec=find_by_name(binding),
        binding=binding,
        model="deepseek-v4-flash",
        reasoning_effort="none",
    )
    expected = (
        {"extra_body": metrics._THINKING_OFF}
        if binding == "deepseek"
        else {"reasoning_effort": "none"}
    )
    assert kwargs == expected
    body = {k: v for k, v in _relay_body().items() if k != "extra_body"} | kwargs
    config = _relay_config(provider_name=binding, binding=binding)
    assert metrics.plan_request_bound(config, _RELAY_ID, "chat", body, _RELAY_RATES)


def test_saving_a_relay_model_scopes_the_meter_to_its_binding(monkeypatch):
    monkeypatch.setattr(
        metrics, "_catalog_binding", lambda p, m: _relay_config(profile_id=p, model_id=m)
    )
    assert metrics.validate_plan_meter("relay-a", "flash", "relay_chat_v1") == _RELAY_ID
    assert metrics.validate_plan_meter("relay-a", "flash", _RELAY_ID) == _RELAY_ID
    assert "relay_chat_v1" in {m["meter_id"] for m in metrics.public_plan_meters()}


class _RelayStore:
    def __init__(self):
        self.calls = []

    def __getattr__(self, name):
        return lambda *args, **kwargs: self.calls.append((name, args))


def _relay_attempt(store):
    return metrics.PlanAttempt(
        identity=NS(is_admin=False),
        store=store,
        attempt_id="a1",
        fence="f1",
        config=_relay_config(),
        kind="chat",
        meter_id=_RELAY_ID,
        output_cap=1000,
        rates=_RELAY_RATES,
        upper_bound_units=10**9,
    )


def test_relay_attempt_settles_even_when_the_relay_renames_the_model():
    store = _RelayStore()
    _relay_attempt(store).complete(NS(model="deepseek-v4.1-flash-1017", usage=_native_usage()))
    assert [name for name, _ in store.calls] == ["save_server_receipt", "settle"]
    assert store.calls[1][1][2] == {
        "input": 5,
        "output": 11,
        "cache_read": 2,
        "cache_write": 0,
        "reasoning": 0,
    }


def test_usage_beyond_the_declared_window_disables_only_that_binding():
    store = _RelayStore()
    usage = {"prompt_tokens": 128001, "completion_tokens": 1, "total_tokens": 128002}
    _relay_attempt(store).complete(NS(model="deepseek-v4-flash", usage=usage))
    assert ("disable_meter", (_RELAY_ID, "raw_token_contract_exceeded")) in store.calls
    assert "settle" not in [name for name, _ in store.calls]
    assert store.calls[-1][0] == "pending"


@pytest.mark.parametrize(
    "overrides",
    [{"completion_tokens_details": {"reasoning_tokens": 1}}, {"reasoning_tokens": 1}],
)
def test_binding_that_ignores_thinking_off_is_disabled_after_one_held_call(overrides):
    """请求已要求关闭思考，上游仍返回思维链：不结算，并停用这个绑定，免得每次调用都冻结一份预占。"""
    usage = _native_usage(**overrides)
    with pytest.raises(ValueError):
        metrics.normalize_plan_usage(usage, "chat", relay=True)
    # 流式的收尾块要算“用量已到”，这样才会走进 complete() 里的停用分支。
    assert metrics._has_complete_plan_usage(NS(usage=usage), "chat", relay=True)
    store = _RelayStore()
    _relay_attempt(store).complete(NS(model="glm-5.3", usage=usage))
    assert ("disable_meter", (_RELAY_ID, "thinking_not_disabled")) in store.calls
    assert "settle" not in [name for name, _ in store.calls]
    assert store.calls[-1] == ("pending", ("a1", "f1", "thinking_not_disabled"))


class _RelayStreamAttempt(_PlanStreamAttempt):
    meter_id = _RELAY_ID

    def complete(self, response):
        self.usage = metrics.normalize_plan_usage(response.usage, self.kind, relay=True)
        self.settled += 1
        self.finished = True


@pytest.mark.asyncio
@pytest.mark.parametrize("trailing_usage_chunk", [False, True])
async def test_relay_stream_settles_only_on_the_closing_usage(trailing_usage_chunk):
    """有的中转站每块都带累计 usage，有的在收尾后单发一块：都只按最终值结算一次。"""
    partial = {"prompt_tokens": 7, "completion_tokens": 1, "total_tokens": 8}
    final = _native_usage()

    async def chunks():
        yield NS(choices=[NS(delta=NS(content="你"), finish_reason=None)], usage=partial)
        if trailing_usage_chunk:
            yield NS(choices=[NS(delta=NS(content=""), finish_reason="stop")], usage=None)
            yield NS(choices=[], usage=final)
        else:
            yield NS(choices=[NS(delta=NS(content=""), finish_reason="stop")], usage=final)

    attempt = _RelayStreamAttempt()
    async for _ in metrics.PlanMeteredStream(chunks(), attempt):
        pass
    assert attempt.settled == 1 and attempt.pending_reasons == []
    assert attempt.usage["output"] == 11
