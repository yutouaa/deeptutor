"""Unit tests for shared CLI helpers."""

from __future__ import annotations

import pytest

from deeptutor.multi_user.context import reset_current_user, set_current_user
from deeptutor.multi_user.paths import local_admin_user
from deeptutor_cli.common import TurnStreamRenderer, parse_json_object


def test_parse_json_object_whitespace_is_empty_dict() -> None:
    assert parse_json_object("   ") == {}


def test_parse_json_object_invalid_json_still_errors() -> None:
    with pytest.raises(ValueError, match="Invalid JSON config"):
        parse_json_object("{")


@pytest.mark.parametrize(
    "cost,expected",
    [
        (None, "人民币估算：未知"),
        ("0", "人民币估算：0元"),
        ("0.00000000000001", "人民币估算：0.00000000000001元"),
        ("NaN", "人民币估算：未知"),
        ("-1", "人民币估算：未知"),
        (0.5, "人民币估算：未知"),
        (False, "人民币估算：未知"),
    ],
)
def test_turn_summary_cny_known_unknown_and_tiny(cost, expected):
    renderer = TurnStreamRenderer(app=None, turn_id="fixture-turn")
    renderer._result_meta = {
        "metadata": {"cost_summary": {"total_cost_cny": cost, "total_tokens": 25}}
    }
    summary = renderer.summary_suffix()
    assert expected in summary
    assert "tokens=25" in summary
    assert "非供应商账单" in summary
    assert "$" not in summary and "USD" not in summary


def test_turn_summary_without_usage_keeps_existing_empty_output():
    renderer = TurnStreamRenderer(app=None, turn_id="fixture-turn")
    assert renderer.summary_suffix() == ""


@pytest.mark.parametrize("role", ["student", "missing"])
def test_turn_summary_does_not_show_supplier_cost_without_management_role(monkeypatch, role):
    from types import SimpleNamespace

    monkeypatch.setattr(
        "deeptutor.multi_user.context.get_current_user_or_none",
        lambda: SimpleNamespace(is_admin=False) if role == "student" else None,
    )
    monkeypatch.setattr("deeptutor.services.plans.access.current_billing_identity", lambda: None)
    renderer = TurnStreamRenderer(app=None, turn_id="fixture-turn")
    renderer._result_meta = {
        "metadata": {"cost_summary": {"total_cost_cny": "0.0042", "total_tokens": 25}}
    }
    summary = renderer.summary_suffix()
    assert "tokens=25" in summary
    assert "0.0042" not in summary and "人民币" not in summary


@pytest.fixture(autouse=True)
def _explicit_management_diagnostics():
    token = set_current_user(local_admin_user())
    try:
        yield
    finally:
        reset_current_user(token)
