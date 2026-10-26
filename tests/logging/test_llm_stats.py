"""Native CNY diagnostic estimates use non-production fixture quotes only."""

from copy import deepcopy
from dataclasses import asdict
from decimal import Decimal
import logging

import pytest

from deeptutor.logging.stats.llm_stats import LLMStats, calculate_cost_cny, format_cost_cny
from deeptutor.multi_user.context import reset_current_user, set_current_user
from deeptutor.multi_user.paths import local_admin_user
from deeptutor.runtime.agentic.usage import UsageTracker


@pytest.fixture
def priced_call():
    # Fixture quote is not a production price or a source registration.
    return {
        "provider": "fixture-a",
        "model": "fixture-model",
        "prompt_tokens": 1000,
        "completion_tokens": 500,
        "price_cny": {
            "currency": "CNY",
            "provider": "fixture-a",
            "model": "fixture-model",
            "version": "fixture-only-v1",
            "rates_per_million": {
                "input": "2",
                "cache_read": "0.5",
                "cache_write": "3",
                "output": "8",
                "reasoning": "10",
            },
        },
        # Cache is already in prompt, reasoning already in completion.
        "billable_tokens": {
            "input": 600,
            "cache_read": 300,
            "cache_write": 100,
            "output": 300,
            "reasoning": 200,
        },
    }


def test_prices_mutually_exclusive_categories_without_double_counting(priced_call):
    assert calculate_cost_cny(**priced_call) == "0.00605"


@pytest.mark.parametrize(
    "field,value",
    [
        ("provider", ""),
        ("provider", "another-provider"),
        ("model", ""),
        ("model", "another-model"),
    ],
)
def test_exact_call_binding_required(priced_call, field, value):
    priced_call[field] = value
    assert calculate_cost_cny(**priced_call) is None


@pytest.mark.parametrize(
    "field,value",
    [
        ("currency", "USD"),
        ("currency", None),
        ("provider", ""),
        ("model", "unbound"),
        ("version", ""),
        ("version", None),
    ],
)
def test_quote_identity_currency_and_version_required(priced_call, field, value):
    priced_call["price_cny"][field] = value
    assert calculate_cost_cny(**priced_call) is None


@pytest.mark.parametrize("value", [0.1, True, "-1", "NaN", "Infinity", "", None])
def test_invalid_rates_are_unknown(priced_call, value):
    priced_call["price_cny"]["rates_per_million"]["input"] = value
    assert calculate_cost_cny(**priced_call) is None


@pytest.mark.parametrize(
    "change",
    [
        {"input": 1000},  # Cache cannot be added to a full prompt again.
        {"output": 500},  # Reasoning cannot be added to a full completion again.
        {"reasoning": -1},
        {"input": True},
        {"input": 600.0},
    ],
)
def test_invalid_or_double_counted_usage_is_unknown(priced_call, change):
    priced_call["billable_tokens"].update(change)
    assert calculate_cost_cny(**priced_call) is None


def test_missing_applicable_category_or_rate_is_unknown(priced_call):
    missing = deepcopy(priced_call)
    del missing["billable_tokens"]["reasoning"]
    assert calculate_cost_cny(**missing) is None
    del priced_call["price_cny"]["rates_per_million"]["cache_read"]
    assert calculate_cost_cny(**priced_call) is None


def test_known_zero_and_tiny_nonzero_are_not_unknown_or_rounded(priced_call):
    priced_call["billable_tokens"] = dict.fromkeys(priced_call["billable_tokens"], 0)
    priced_call["prompt_tokens"] = priced_call["completion_tokens"] = 0
    assert calculate_cost_cny(**priced_call) == "0"
    assert format_cost_cny("0") == "人民币估算：0元（非供应商账单）"
    priced_call["prompt_tokens"] = priced_call["billable_tokens"]["input"] = 1
    priced_call["price_cny"]["rates_per_million"]["input"] = "0.00000001"
    tiny = calculate_cost_cny(**priced_call)
    assert tiny == "0.00000000000001"
    assert "0.00000000000001元" in format_cost_cny(tiny)
    assert "未知" in format_cost_cny(None)


def test_decimal_arithmetic_retains_large_integer_and_fraction(priced_call):
    priced_call["prompt_tokens"] = 10**40 + 1
    priced_call["completion_tokens"] = 0
    priced_call["billable_tokens"] = dict.fromkeys(priced_call["billable_tokens"], 0)
    priced_call["billable_tokens"]["input"] = priced_call["prompt_tokens"]
    priced_call["price_cny"]["rates_per_million"]["input"] = "1"
    assert calculate_cost_cny(**priced_call) == "10000000000000000000000000000000000.000001"


def _record(tracker, call):
    tracker.add_from_response(
        {"prompt_tokens": call["prompt_tokens"], "completion_tokens": call["completion_tokens"]},
        **{key: call[key] for key in ("provider", "model", "price_cny", "billable_tokens")},
    )


def test_runtime_prices_each_model_and_provider_then_propagates_unknown(priced_call):
    tracker = UsageTracker(model="constructor-is-not-a-price")
    _record(tracker, priced_call)
    second = deepcopy(priced_call)
    second["provider"] = second["price_cny"]["provider"] = "fixture-b"
    second["price_cny"]["rates_per_million"] = {
        key: str(Decimal(rate) * 2)
        for key, rate in second["price_cny"]["rates_per_million"].items()
    }
    _record(tracker, second)  # Same model, different provider and price.
    third = deepcopy(priced_call)
    third["model"] = third["price_cny"]["model"] = "fixture-model-2"
    _record(tracker, third)
    assert tracker.summary()["total_cost_cny"] == "0.0242"
    assert tracker.summary()["total_tokens"] == 4500
    tracker.add_from_response({"prompt_tokens": 100, "completion_tokens": 10})
    assert tracker.summary()["total_cost_cny"] is None
    assert tracker.summary()["total_calls"] == 4
    assert not any("usd" in key for key in tracker.summary())


def test_runtime_without_price_does_not_guess_and_estimates_poison_cash(priced_call):
    tracker = UsageTracker(model="gpt-4o-mini")
    tracker.add_usage(model="gpt-4o-mini", user_prompt="a" * 35, response_text="b" * 70)
    assert tracker.summary()["total_cost_cny"] is None
    assert tracker.summary()["total_tokens"] == 30
    _record(tracker, priced_call)
    assert tracker.summary()["total_cost_cny"] is None


def test_empty_text_only_call_does_not_preserve_known_cash_subtotal(priced_call):
    tracker = UsageTracker()
    _record(tracker, priced_call)
    tracker.add_usage(model="unpriced-empty-response")
    assert tracker.summary()["total_cost_cny"] is None
    assert tracker.summary()["total_calls"] == 1
    assert tracker.summary()["total_tokens"] == 1500


@pytest.mark.parametrize("value", [True, "1000", -1000, 1000.0])
def test_coerced_token_display_never_authorizes_cny_estimate(priced_call, value):
    tracker = UsageTracker()
    args = {key: priced_call[key] for key in ("provider", "model", "price_cny", "billable_tokens")}
    tracker.add_from_response({"prompt_tokens": value, "completion_tokens": 500}, **args)
    assert tracker.summary()["total_cost_cny"] is None


def test_explicit_zero_runtime_call_is_recorded(priced_call):
    tracker = UsageTracker()
    priced_call["prompt_tokens"] = priced_call["completion_tokens"] = 0
    priced_call["billable_tokens"] = dict.fromkeys(priced_call["billable_tokens"], 0)
    _record(tracker, priced_call)
    assert tracker.summary()["total_cost_cny"] == "0"
    assert tracker.summary()["total_calls"] == 1


def test_stats_summary_records_log_and_reset_are_cny(priced_call, caplog):
    stats = LLMStats("Fixture")
    stats.add_call(**priced_call)
    assert stats.get_summary()["total_cost_cny"] == "0.00605"
    assert asdict(stats.calls[0])["cost_cny"] == "0.00605"
    assert asdict(stats.calls[0])["price_version"] == "fixture-only-v1"
    with caplog.at_level(logging.INFO):
        stats.log_summary()
    assert "人民币估算：0.00605元（非供应商账单）" in caplog.text
    assert "USD" not in caplog.text and "$" not in caplog.text
    stats.add_call(model="unknown", prompt_tokens=1, completion_tokens=1)
    assert stats.get_summary()["total_cost_cny"] is None
    stats.reset()
    assert stats.get_summary()["calls"] == 0
    assert stats.get_summary()["total_cost_cny"] == "0"
    stats.add_call(**priced_call)
    assert stats.total_cost_cny == "0.00605"


def test_stats_text_estimates_do_not_become_known_cash(priced_call):
    stats = LLMStats()
    del priced_call["prompt_tokens"]
    del priced_call["completion_tokens"]
    stats.add_call(user_prompt="one two three", response="four five", **priced_call)
    assert stats.get_summary()["total_tokens"] > 0
    assert stats.total_cost_cny is None


@pytest.mark.parametrize("role", ["student", "missing"])
def test_stats_projection_and_log_hide_cash_without_management_role(
    priced_call, monkeypatch, caplog, role
):
    from types import SimpleNamespace

    stats = LLMStats("Fixture")
    stats.add_call(**priced_call)
    assert stats.total_cost_cny == "0.00605"
    monkeypatch.setattr(
        "deeptutor.multi_user.context.get_current_user_or_none",
        lambda: SimpleNamespace(is_admin=False) if role == "student" else None,
    )
    monkeypatch.setattr("deeptutor.services.plans.access.current_billing_identity", lambda: None)
    assert "total_cost_cny" not in stats.get_summary()
    assert stats.get_summary()["total_tokens"] == 1500
    with caplog.at_level(logging.INFO):
        stats.log_summary()
    assert "0.00605" not in caplog.text and "人民币" not in caplog.text


@pytest.fixture(autouse=True)
def _explicit_management_diagnostics():
    token = set_current_user(local_admin_user())
    try:
        yield
    finally:
        reset_current_user(token)
