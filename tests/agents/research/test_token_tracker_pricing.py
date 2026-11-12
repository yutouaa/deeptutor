"""Legacy research diagnostics use native CNY call quotes, never a price table."""

import json

import pytest

from deeptutor.agents.research.utils.token_tracker import TokenTracker


def _call(provider="fixture-a", model="fixture-model"):
    # Non-production quote; it does not register a runtime price.
    return {
        "agent_name": "fixture-agent",
        "stage": "fixture-stage",
        "model": model,
        "provider": provider,
        "prompt_tokens": 100,
        "completion_tokens": 20,
        "price_cny": {
            "currency": "CNY",
            "provider": provider,
            "model": model,
            "version": "fixture-v1",
            "rates_per_million": {
                "input": "2",
                "cache_read": "1",
                "output": "10",
                "reasoning": "20",
            },
        },
        "billable_tokens": {
            "input": 60,
            "cache_read": 40,
            "cache_write": 0,
            "output": 10,
            "reasoning": 10,
        },
    }


def test_native_cny_summary_groups_records_export_and_reset(tmp_path):
    tracker = TokenTracker(prefer_tiktoken=False)
    tracker.add_usage(**_call())
    tracker.add_usage(**_call(provider="fixture-b"))
    summary = tracker.get_summary()
    assert summary["total_cost_cny"] == "0.00092"
    assert summary["total_tokens"] == 240
    for name in ("by_agent", "by_model", "by_method"):
        assert next(iter(summary[name].values()))["cost_cny"] == "0.00092"
    assert tracker.usage_records[0].to_dict()["price_version"] == "fixture-v1"
    assert "人民币估算：0.00092元（非供应商账单）" in tracker.format_summary()
    tracker.save(str(tmp_path / "diagnostics.json"))
    saved = json.loads((tmp_path / "diagnostics.json").read_text(encoding="utf-8"))
    assert saved["records"][0]["cost_cny"] == "0.00046"
    assert saved["summary"]["total_cost_cny"] == "0.00092"
    assert "usd" not in json.dumps(saved).lower()
    assert "USD" not in tracker.format_summary() and "$" not in tracker.format_summary()
    tracker.reset()
    assert tracker.get_summary()["total_calls"] == 0
    assert tracker.get_summary()["total_cost_cny"] == "0"
    assert tracker.get_summary()["by_model"] == {}


def test_unknown_call_propagates_through_all_groups_and_export(tmp_path):
    tracker = TokenTracker(prefer_tiktoken=False)
    call = _call()
    tracker.add_usage(**call)
    call["price_cny"] = None
    tracker.add_usage(**call)
    summary = tracker.get_summary()
    assert summary["total_cost_cny"] is None
    for name in ("by_agent", "by_model", "by_method"):
        assert next(iter(summary[name].values()))["cost_cny"] is None
    assert "人民币估算：未知" in tracker.format_summary()
    tracker.save(str(tmp_path / "unknown.json"))
    saved = json.loads((tmp_path / "unknown.json").read_text(encoding="utf-8"))
    assert saved["summary"]["total_cost_cny"] is None
    assert saved["records"][1]["cost_cny"] is None


def test_unknown_model_and_text_estimates_never_get_fallback_cash():
    tracker = TokenTracker(prefer_tiktoken=False)
    tracker.add_usage(
        "agent",
        "stage",
        "gpt-4o-mini",
        system_prompt="one two three",
        response_text="four five",
    )
    summary = tracker.get_summary()
    assert summary["total_tokens"] > 0
    assert summary["total_cost_cny"] is None
    assert summary["by_method"]["estimated"]["cost_cny"] is None


def test_zero_and_tiny_cny_survive_format_and_save(tmp_path):
    tracker = TokenTracker(prefer_tiktoken=False)
    call = _call()
    call["prompt_tokens"] = call["completion_tokens"] = 0
    call["billable_tokens"] = dict.fromkeys(call["billable_tokens"], 0)
    tracker.add_usage(**call)
    assert tracker.get_summary()["total_cost_cny"] == "0"
    assert "人民币估算：0元" in tracker.format_summary()
    call["prompt_tokens"] = call["billable_tokens"]["input"] = 1
    call["price_cny"]["rates_per_million"]["input"] = "0.00000001"
    tracker.add_usage(**call)
    assert tracker.get_summary()["total_cost_cny"] == "0.00000000000001"
    assert "0.00000000000001元" in tracker.format_summary()
    tracker.save(str(tmp_path / "tiny.json"))
    saved = json.loads((tmp_path / "tiny.json").read_text(encoding="utf-8"))
    assert saved["summary"]["total_cost_cny"] == "0.00000000000001"


def test_token_counts_still_preserved_without_quote():
    tracker = TokenTracker(prefer_tiktoken=False)
    tracker.add_usage(
        "agent",
        "stage",
        "same-name",
        token_counts={"prompt_tokens": 30, "completion_tokens": 20},
    )
    assert tracker.get_summary()["total_tokens"] == 50
    assert tracker.get_summary()["total_cost_cny"] is None


@pytest.mark.parametrize(
    "model",
    ["gpt-4o-mini-2024-07-18", "openai/gpt-4o-mini", "gpt-4o-2024-08-06"],
)
def test_dated_and_prefixed_models_require_an_exact_cny_quote(model):
    tracker = TokenTracker(prefer_tiktoken=False)
    call = _call(model=model)
    tracker.add_usage(**call)
    assert tracker.get_summary()["total_cost_cny"] == "0.00046"

    call["price_cny"]["model"] = "gpt-4o"
    tracker.add_usage(**call)
    assert tracker.usage_records[-1].cost_cny is None

    call["price_cny"] = None
    tracker.add_usage(**call)
    assert tracker.get_summary()["total_cost_cny"] is None
