"""学生的套餐还剩多少：把套餐快照整理成几个百分比和一个状态。

算法照搬网页的 ``web/features/student-shell/quota.ts``，让微信里说的「还剩多少」和学生在网页上
看到的是同一个答案；改一边时另一边要跟着改（``tests/services/wechat/test_quota.py`` 两边用同样的例子）。
学生只会看到百分比和日期，从不看到点数。
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

#: 低于这个百分比算「额度紧张」。
QUOTA_TIGHT_PERCENT = 20

#: 状态：ok 充足，tight 紧张，week_exhausted 本周用完，total_exhausted 全部用完，
#: expired 套餐到期，none 还没有套餐，held 只是有一条回答还没结算完。
STATES = ("ok", "tight", "week_exhausted", "total_exhausted", "expired", "none", "held")
#: 这些状态下发问会被拒绝。
BLOCKING_STATES = frozenset(STATES) - {"ok", "tight"}


@dataclass(frozen=True, slots=True)
class QuotaSummary:
    state: str
    plan_name: str | None = None
    #: 整个套餐（含加油包）还剩的比例，0 到 100；不知道就是 None。
    total_percent: int | None = None
    week_percent: int | None = None
    expires_at: str | None = None
    #: 周额度什么时候刷新（ISO 时间）。
    reset_at: str | None = None

    @property
    def blocks_sending(self) -> bool:
        return self.state in BLOCKING_STATES


def _units(value: Any) -> int | None:
    if isinstance(value, str) and value.isdigit():
        return int(value)
    return None


def _sum(values: list[int | None]) -> int | None:
    total = 0
    for value in values:
        if value is None:
            return None
        total += value
    return total


def percent_left(available: int | None, total: int | None) -> int | None:
    """还剩的整数百分比；有剩余但不足 1% 时算 1，不会显示成 0。"""
    if available is None or total is None or total <= 0:
        return None
    if available <= 0:
        return 0
    if available >= total:
        return 100
    return max(1, available * 100 // total)


def _mapping(value: Any) -> Mapping[str, Any]:
    return value if isinstance(value, Mapping) else {}


def summarize(snapshot: Mapping[str, Any] | None) -> QuotaSummary | None:
    """套餐快照（``/api/plans/me`` 的内容）→ 摘要；没有快照就是 None。"""
    if not isinstance(snapshot, Mapping):
        return None
    plan = snapshot.get("plan")
    plan_name = plan.get("name") if isinstance(plan, Mapping) else None
    plan_name = plan_name if isinstance(plan_name, str) and plan_name else None
    expires_at = snapshot.get("expires_at") if isinstance(snapshot.get("expires_at"), str) else None
    status = snapshot.get("status")
    if status == "none":
        return QuotaSummary("none", plan_name)
    if status == "expired":
        return QuotaSummary("expired", plan_name, expires_at=expires_at)

    base = _mapping(snapshot.get("base"))
    addons = [_mapping(item) for item in snapshot.get("addons") or []]
    issued = _sum(
        [_units(base.get("issued_units")), *[_units(a.get("issued_units")) for a in addons]]
    )
    available = _sum(
        [_units(base.get("available_units")), *[_units(a.get("available_units")) for a in addons]]
    )
    total_percent = percent_left(available, issued)
    week = _mapping(snapshot.get("week"))
    week_limit = _units(week.get("limit_units"))
    week_percent = percent_left(_units(week.get("remaining_units")), week_limit)
    reset_at = snapshot.get("next_reset_at")
    common = {
        "plan_name": plan_name,
        "total_percent": total_percent,
        "week_percent": week_percent,
        "expires_at": expires_at,
        "reset_at": reset_at if isinstance(reset_at, str) else None,
    }

    admission = _units(_mapping(snapshot.get("totals")).get("admission_available_units"))
    if admission is None:
        return QuotaSummary("held", **common)
    if admission == 0:
        consumed = _units(base.get("consumed_units"))
        base_issued = _units(base.get("issued_units"))
        if consumed is not None and base_issued is not None and consumed >= base_issued:
            return QuotaSummary("total_exhausted", **common)
        week_consumed = _units(week.get("consumed_units"))
        if week_consumed is not None and week_limit is not None and week_consumed >= week_limit:
            return QuotaSummary("week_exhausted", **common)
        return QuotaSummary("held", **common)

    lowest = min(
        100 if total_percent is None else total_percent,
        100 if week_percent is None else week_percent,
    )
    return QuotaSummary("tight" if lowest < QUOTA_TIGHT_PERCENT else "ok", **common)


def current_summary(student_id: str) -> QuotaSummary | None:
    """读这个学生现在的套餐快照并整理；读不到（账本打不开等）就是 None，不抛错。"""
    try:
        from deeptutor.services.plans.store import get_plan_store

        return summarize(get_plan_store().snapshot(student_id))
    except Exception:
        return None
