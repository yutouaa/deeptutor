"""套餐摘要：和网页 ``web/tests/student-shell-quota.spec.ts`` 用同一批例子，两边必须给出同一个答案。"""

from __future__ import annotations

import copy

import pytest

from deeptutor.services.wechat import quota
from deeptutor.services.wechat.quota import QuotaSummary, percent_left, summarize


def pool(issued: str, consumed: str, reserved: str = "0") -> dict:
    return {
        "issued_units": issued,
        "consumed_units": consumed,
        "reserved_units": reserved,
        "expired_units": "0",
        "available_units": str(int(issued) - int(consumed) - int(reserved)),
        "pending_units": "0",
    }


EMPTY_TOTALS = {
    "addon_available_units": "0",
    "held_units": "0",
    "pending_units": "0",
    "normal_available_units": "0",
    "admission_available_units": "0",
}


def snapshot(**overrides) -> dict:
    base = {
        "account_id": "student",
        "status": "active",
        "plan": {"name": "Standard"},
        "expires_at": "2027-01-01T00:00:00Z",
        "next_reset_at": "2026-12-07T16:00:00Z",
        "base": pool("1000", "100"),
        "week": {
            "limit_units": "250",
            "consumed_units": "50",
            "reserved_units": "0",
            "pending_units": "0",
            "remaining_units": "200",
        },
        "addons": [],
        "totals": {
            "addon_available_units": "0",
            "held_units": "0",
            "pending_units": "0",
            "normal_available_units": "200",
            "admission_available_units": "200",
        },
    }
    return {**copy.deepcopy(base), **overrides}


def test_percentages_round_down_but_a_remainder_is_never_zero():
    assert percent_left(1, 1000) == 1
    assert percent_left(999, 1000) == 99
    assert percent_left(0, 1000) == 0
    assert percent_left(1000, 1000) == 100
    assert percent_left(5000, 1000) == 100


def test_there_is_no_percentage_without_a_total_to_measure_against():
    assert percent_left(None, 10) is None
    assert percent_left(5, None) is None
    assert percent_left(5, 0) is None


def test_plenty_left_while_both_the_plan_and_the_week_have_room():
    view = summarize(snapshot())
    assert view == QuotaSummary(
        "ok",
        "Standard",
        total_percent=90,
        week_percent=80,
        expires_at="2027-01-01T00:00:00Z",
        reset_at="2026-12-07T16:00:00Z",
    )
    assert not view.blocks_sending


def test_running_low_when_either_allowance_drops_under_the_line():
    week = {
        "limit_units": "250",
        "consumed_units": "230",
        "reserved_units": "0",
        "pending_units": "0",
        "remaining_units": "20",
    }
    view = summarize(snapshot(week=week))
    assert view.week_percent < quota.QUOTA_TIGHT_PERCENT
    assert view.state == "tight"
    assert not view.blocks_sending


def test_add_ons_count_toward_the_total():
    view = summarize(
        snapshot(
            addons=[{"grant_id": "g", "name": "Top-up", "expires_at": None, **pool("500", "0")}]
        )
    )
    # 900 + 500 剩下，共 1000 + 500
    assert view.total_percent == 93


def test_the_whole_plan_used_up():
    view = summarize(snapshot(base=pool("1000", "1000"), totals=EMPTY_TOTALS))
    assert view.state == "total_exhausted"
    assert view.blocks_sending


def test_the_week_used_up_while_the_plan_still_has_points():
    week = {
        "limit_units": "250",
        "consumed_units": "250",
        "reserved_units": "0",
        "pending_units": "0",
        "remaining_units": "0",
    }
    view = summarize(snapshot(week=week, totals=EMPTY_TOTALS))
    assert view.state == "week_exhausted"
    assert view.reset_at == "2026-12-07T16:00:00Z"
    assert view.blocks_sending


def test_settling_not_exhausted_while_a_reply_still_holds_the_points():
    week = {
        "limit_units": "250",
        "consumed_units": "50",
        "reserved_units": "200",
        "pending_units": "0",
        "remaining_units": "0",
    }
    view = summarize(
        snapshot(
            base=pool("1000", "100", "900"),
            week=week,
            totals={**EMPTY_TOTALS, "held_units": "900"},
        )
    )
    assert view.state == "held"
    assert view.blocks_sending


def test_no_plan_an_expired_plan_and_no_snapshot():
    assert summarize(snapshot(status="none", plan=None, expires_at=None)).state == "none"
    assert summarize(snapshot(status="expired")).state == "expired"
    assert summarize(None) is None
    assert summarize("nonsense") is None  # type: ignore[arg-type]
    assert summarize(snapshot(status="none")).blocks_sending
    assert summarize(snapshot(status="expired")).blocks_sending


def test_unreadable_numbers_mean_settling_not_a_made_up_percentage():
    broken = snapshot(totals={**EMPTY_TOTALS, "admission_available_units": "n/a"})
    assert summarize(broken).state == "held"
    odd = snapshot(base={**pool("1000", "100"), "available_units": "?"})
    assert summarize(odd).total_percent is None


@pytest.mark.parametrize("value", [None, [], "x"])
def test_odd_containers_do_not_crash(value):
    view = summarize(snapshot(addons=value, week=value, plan=value))
    assert view is not None


def test_current_summary_swallows_a_broken_ledger(monkeypatch):
    def boom():
        raise RuntimeError("ledger offline")

    monkeypatch.setattr("deeptutor.services.plans.store.get_plan_store", boom)
    assert quota.current_summary("u_" + "a" * 32) is None
