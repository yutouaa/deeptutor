import assert from "node:assert/strict";
import test from "node:test";
import { attentionRank, buildOverviewRows, countOverview, needsAction, summarizeStudentPlan } from "../features/plans/student-plan-state";
import type { PlanSnapshot } from "../features/plans/types";

const NOW = new Date("2026-12-12T08:00:00Z");
const POINT = 1_000_000; // 1 点 = 1,000,000 单位

const units = (points: number) => String(points * POINT);
const daysFromNow = (days: number) => new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000).toISOString();

function snapshot(overrides: {
  status?: PlanSnapshot["status"];
  issued?: number;
  available?: number;
  addon?: number;
  weekLimit?: number;
  weekRemaining?: number;
  expiresInDays?: number | null;
  plan?: boolean;
}): PlanSnapshot {
  const {
    status = "active", issued = 800, available = 500, addon = 0, weekLimit = 250, weekRemaining = 200,
    expiresInDays = 30, plan = true,
  } = overrides;
  return {
    account_id: "u_1",
    addons: [],
    base: {
      issued_units: units(issued), consumed_units: units(issued - available), reserved_units: "0",
      expired_units: "0", available_units: units(available), pending_units: "0",
    },
    entitlement_revision: 1,
    expires_at: expiresInDays === null ? null : daysFromNow(expiresInDays),
    next_reset_at: null,
    period_id: "p_1",
    plan: plan ? { template_id: "t", version: 1, name: "月卡 进阶版", level: 2, total_units: units(issued), weekly_units: units(weekLimit), duration_days: 30, models: [] } : null,
    started_at: null,
    status,
    totals: {
      addon_available_units: units(addon), held_units: "0", pending_units: "0",
      normal_available_units: units(available), admission_available_units: units(available + addon),
    },
    updated_at: NOW.toISOString(),
    week: {
      index: 0, started_at: NOW.toISOString(), expires_at: daysFromNow(7), limit_units: units(weekLimit),
      consumed_units: units(weekLimit - weekRemaining), reserved_units: "0", remaining_units: units(weekRemaining), pending_units: "0",
    },
  } as unknown as PlanSnapshot;
}

test("a student without a plan, or with an expired one, is flagged", () => {
  assert.equal(summarizeStudentPlan(snapshot({ status: "none", plan: false, expiresInDays: null, issued: 0, available: 0 }), NOW).state, "none");
  assert.equal(summarizeStudentPlan(snapshot({ status: "expired", expiresInDays: -2 }), NOW).state, "expired");
});

test("an active plan reports its name, remaining points and a rounded-up number of days", () => {
  const summary = summarizeStudentPlan(snapshot({ expiresInDays: 29.2 }), NOW);
  assert.equal(summary.state, "active");
  assert.equal(summary.planName, "月卡 进阶版");
  assert.equal(summary.level, 2);
  assert.equal(summary.daysLeft, 30);
  assert.equal(summary.remainingUnits, units(500));
  assert.equal(summary.issuedUnits, units(800));
  assert.equal(summary.remainingPercent, 62);
  assert.equal(summary.weekRemainingUnits, units(200));
  assert.equal(summary.weekLimitUnits, units(250));
});

test("a plan about to run out of time, points or weekly allowance is called out in that order", () => {
  assert.equal(summarizeStudentPlan(snapshot({ available: 0 }), NOW).state, "exhausted");
  // 套餐点数用完但加油包还有，学生还能用，只是已经「不足」。
  assert.equal(summarizeStudentPlan(snapshot({ available: 0, addon: 20 }), NOW).state, "low");
  assert.equal(summarizeStudentPlan(snapshot({ expiresInDays: 7 }), NOW).state, "expiring");
  assert.equal(summarizeStudentPlan(snapshot({ expiresInDays: 8 }), NOW).state, "active");
  assert.equal(summarizeStudentPlan(snapshot({ weekRemaining: 0 }), NOW).state, "week_exhausted");
  assert.equal(summarizeStudentPlan(snapshot({ weekRemaining: 0, addon: 5 }), NOW).state, "active");
  assert.equal(summarizeStudentPlan(snapshot({ available: 80 }), NOW).state, "low");
  assert.equal(summarizeStudentPlan(snapshot({ available: 81 }), NOW).state, "active");
  // 点数用完比快到期更要紧。
  assert.equal(summarizeStudentPlan(snapshot({ available: 0, expiresInDays: 3 }), NOW).state, "exhausted");
});

test("the day count never goes below zero and a missing expiry stays unknown", () => {
  assert.equal(summarizeStudentPlan(snapshot({ expiresInDays: 0 }), NOW).daysLeft, 0);
  assert.equal(summarizeStudentPlan(snapshot({ expiresInDays: -3 }), NOW).daysLeft, 0);
  assert.equal(summarizeStudentPlan(snapshot({ expiresInDays: null }), NOW).daysLeft, null);
});

test("points beyond float precision keep their exact percentage", () => {
  const huge = snapshot({});
  const mutable = huge as unknown as { base: { issued_units: string; available_units: string } };
  mutable.base.issued_units = "9007199254740993000000";
  mutable.base.available_units = "4503599627370496500000";
  assert.equal(summarizeStudentPlan(huge, NOW).remainingPercent, 50);
});

test("students that need the administrator come first, disabled accounts last", () => {
  const order = ["none", "exhausted", "expired", "expiring", "week_exhausted", "low", "active"] as const;
  const ranks = order.map((state) => attentionRank(state, false));
  assert.deepEqual([...ranks].sort((a, b) => a - b), ranks);
  assert.ok(attentionRank("none", true) > attentionRank("active", false));
  assert.deepEqual(order.filter(needsAction), ["none", "exhausted", "expired", "expiring"]);
});

test("the overview lists who needs the administrator first and counts each group", () => {
  const snapshots = new Map<string, PlanSnapshot>([
    ["u_ok", snapshot({})],
    ["u_soon", snapshot({ expiresInDays: 3 })],
    ["u_none", snapshot({ status: "none", plan: false, expiresInDays: null, issued: 0, available: 0 })],
    ["u_out", snapshot({ available: 0 })],
    ["u_old", snapshot({ status: "expired", expiresInDays: -1 })],
  ]);
  const students = [
    { id: "u_ok", username: "wang" },
    { id: "u_soon", username: "zhang" },
    { id: "u_off", username: "chen", disabled: true },
    { id: "u_none", username: "li" },
    { id: "u_out", username: "xiao" },
    { id: "u_old", username: "yan" },
    { id: "u_missing", username: "ghost" },
  ];
  const rows = buildOverviewRows(students, snapshots, NOW);

  assert.deepEqual(
    rows.map((row) => row.username),
    ["li", "xiao", "yan", "zhang", "wang", "ghost", "chen"],
  );
  assert.equal(rows.find((row) => row.username === "ghost")?.summary, null);
  assert.deepEqual(countOverview(rows), { students: 7, disabled: 1, plansInForce: 3, withoutPlan: 1, needAction: 4 });
});

test("without plan data the overview still lists the accounts alphabetically", () => {
  const rows = buildOverviewRows([{ id: "b", username: "bob" }, { id: "a", username: "amy", disabled: true }, { id: "c", username: "cat" }], null, NOW);
  assert.deepEqual(rows.map((row) => row.username), ["bob", "cat", "amy"]);
  assert.ok(rows.every((row) => row.summary === null));
  assert.deepEqual(countOverview(rows), { students: 3, disabled: 1, plansInForce: 0, withoutPlan: 0, needAction: 0 });
});
