"""随机操作序列下的账本守恒：不管怎么交错，每个池的数字都必须能由 attempt 记录推出来。

单元测试只覆盖我们想到的顺序；这里用固定种子的随机游走把预占、发出、结算、挂起、
人工处理、加油包、升级、跨周和过期混在一起，每一步之后都用 attempts 表重算一遍，
和 periods 里存的池逐项对账。账本一旦漂移（占用对不上、已用对不上、周额度超发），
这里会在出问题的那一步停下来，并打印种子和步骤。
"""

from __future__ import annotations

import json
import random
import sqlite3

import pytest

from deeptutor.services.plans.access import BillingIdentity, PlanAccessError
from deeptutor.services.plans.store import WEEK_SECONDS
from tests.services.plans.conftest import meter_usage

IN_FLIGHT = {"reserved", "dispatching", "pending_reconciliation"}


def _rows(store, table: str) -> list[dict]:
    with sqlite3.connect(store.path) as db:
        return [json.loads(body) for (body,) in db.execute(f"SELECT body FROM {table}")]  # noqa: S608


def audit_ledger(store) -> None:
    """用 attempts 重算每个池的 reserved / consumed / pending，并和 periods 里存的对账。"""
    attempts = [a for a in _rows(store, "attempts") if "holds" in a]
    for period in _rows(store, "periods"):
        mine = [a for a in attempts if a["snapshot"]["period_id"] == period["id"]]

        def expect(pool: dict, held, shares, pending, label: str) -> None:
            assert pool["reserved_units"] == sum(held), f"{label} reserved"
            assert pool["pending_units"] == sum(pending), f"{label} pending"
            assert pool["consumed_units"] == sum(shares), f"{label} consumed"
            assert pool["pending_units"] <= pool["reserved_units"], f"{label} pending>reserved"
            if "issued_units" in pool:  # 周额度没有 issued / expired，它的上限单独检查
                free = (
                    pool["issued_units"]
                    - pool["consumed_units"]
                    - pool["reserved_units"]
                    - pool["expired_units"]
                )
                assert free >= 0, f"{label} overspent"

        def split(attempt: dict) -> tuple[int, dict[str, int]]:
            """已结算的 attempt 先扣基础池，剩下的按预占顺序扣加油包（与 _allocate 相同）。"""
            consumed = attempt.get("consumed_units") or 0
            if attempt["status"] != "settled":
                return 0, {}
            base = min(consumed, attempt["holds"]["base_units"])
            rest, addons = consumed - base, {}
            for hold in attempt["holds"]["addons"]:
                used = min(rest, hold["units"])
                addons[hold["grant_id"]] = used
                rest -= used
            assert rest == 0, "consumption beyond the holds"
            return base, addons

        live = [a for a in mine if a["status"] in IN_FLIGHT]
        pend = [a for a in mine if a["status"] == "pending_reconciliation"]
        settled = [split(a) for a in mine]
        expect(
            period["base"],
            [a["holds"]["base_units"] for a in live],
            [base for base, _ in settled],
            [a["holds"]["base_units"] for a in pend],
            "base",
        )
        for index, week in period["weeks"].items():
            in_week = [a for a in mine if str(a["snapshot"]["week_index"]) == index]
            expect(
                week,
                [a["holds"]["base_units"] for a in in_week if a["status"] in IN_FLIGHT],
                [split(a)[0] for a in in_week],
                [
                    a["holds"]["base_units"]
                    for a in in_week
                    if a["status"] == "pending_reconciliation"
                ],
                f"week {index}",
            )
            assert week["consumed_units"] + week["reserved_units"] <= week["limit_units"], (
                f"week {index} over its limit"
            )
        for addon in period["addons"]:
            grant = addon["grant_id"]

            def hold_of(attempt, grant=grant):
                return sum(h["units"] for h in attempt["holds"]["addons"] if h["grant_id"] == grant)

            expect(
                addon,
                [hold_of(a) for a in live],
                [split(a)[1].get(grant, 0) for a in mine],
                [hold_of(a) for a in pend],
                f"addon {grant}",
            )
    # 公开快照必须始终能算出来；算不出来就是账本被判为不一致。
    store.snapshot("student")


def apply(store, operation: str, template: dict, action: str, snapshot: dict | None = None):
    return store.apply_action(
        "admin",
        {
            "operation_id": operation,
            "action": action,
            "account_id": "student",
            "template_id": template["template_id"],
            "version": template["version"],
            "source_note": "invariant walk",
            "period_id": snapshot["period_id"] if snapshot else None,
            "expected_revision": snapshot["entitlement_revision"] if snapshot else None,
        },
    )


@pytest.mark.parametrize("seed", range(12))
def test_random_operations_keep_every_pool_reconcilable(plan_store, template, clock, seed):
    rng = random.Random(seed)
    plan = template(operation="plan", total="0.000200", weekly="0.000030", duration=15)
    apply(plan_store, "open", plan, "activate")
    # 每存一个套餐模板就会存一版价格，只有最新那版的模板还能开通：升级和续期都用第二个模板。
    bigger = template(operation="bigger", level=2, total="0.000400", weekly="0.000050", duration=15)
    package = template(operation="package", kind="addon", grant="0.000020")

    counter = iter(range(10_000))
    log: list[str] = []

    def snap() -> dict:
        return plan_store.snapshot("student")

    def pick(*statuses: str) -> dict | None:
        current = [
            a for a in _rows(plan_store, "attempts") if "holds" in a and a["status"] in statuses
        ]
        return rng.choice(current) if current else None

    def step() -> None:
        action = rng.choice(
            ["reserve"] * 5
            + ["send"] * 4
            + ["settle"] * 5
            + ["pending", "reject", "release", "resolve", "resolve"]
            + ["addon", "upgrade", "clock", "clock", "clock", "restore", "renew"]
        )
        log.append(action)
        if action == "reserve":
            identity = BillingIdentity("student", f"op{next(counter)}", "exec", "walk")
            attempt = plan_store.reserve_attempt(
                identity, "p", "m", rng.randint(1, 25), "openai_text_v1"
            )
            assert attempt["status"] == "reserved"
        elif action == "send" and (a := pick("reserved")):
            plan_store.mark_sent(a["attempt_id"], a["fence"])
        elif action == "settle" and (a := pick("dispatching", "pending_reconciliation")):
            # 偶尔超出预占上限：账本必须挂起并停用计量器，而不是多扣。
            count = rng.randint(0, a["upper_bound_units"] + (3 if rng.random() < 0.1 else 0))
            plan_store.settle(
                a["attempt_id"],
                a["fence"],
                meter_usage(input=count, output=0),
                {"reliable": True, "provider_request_id": f"r{next(counter)}"},
            )
        elif action == "pending" and (a := pick("reserved", "dispatching")):
            plan_store.pending(a["attempt_id"], a["fence"], "walk")
        elif action == "reject" and (a := pick("dispatching")):
            plan_store.release_rejected(a["attempt_id"], a["fence"], 500)
        elif action == "release" and (a := pick("reserved")):
            plan_store.release_unsent(a["attempt_id"], a["fence"])
        elif action == "resolve" and (a := pick("pending_reconciliation")):
            plan_store.resolve_pending(
                a["attempt_id"], "admin", rng.choice(["charge_upper_bound", "release"]), "walk"
            )
        elif action == "addon":
            apply(plan_store, f"addon{next(counter)}", package, "addon", snap())
        elif action == "upgrade":
            apply(plan_store, f"up{next(counter)}", bigger, "upgrade", snap())
        elif action == "clock":
            clock[0] += rng.choice(
                [1, 60, 3600, 86400, WEEK_SECONDS - 5, WEEK_SECONDS, 3 * WEEK_SECONDS]
            )
        elif action == "restore":
            plan_store.restore_meter("openai_text_v1", "admin", "walk")
        elif action == "renew" and snap()["status"] != "active":
            apply(plan_store, f"renew{next(counter)}", bigger, "activate")

    for index in range(160):
        try:
            step()
        except PlanAccessError as exc:
            # 拒绝是正常结果（额度不够、已过期、计量器停用、版本变了）；账本不一致不是。
            assert exc.code not in {"ledger_inconsistent", "ledger_unavailable"}, (
                f"seed {seed} step {index} {log[-1]}: {exc.code}"
            )
        try:
            audit_ledger(plan_store)
        except AssertionError as exc:
            raise AssertionError(f"seed {seed} step {index} after {log[-8:]}: {exc}") from exc
