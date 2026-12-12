import type { PlanSnapshot } from "./types";

/**
 * 管理员总览里每位学生的套餐状态：把服务端给的套餐快照折成一个状态和几个数字。
 * 只读展示用，不做任何判断以外的计算；点数是整数字符串（1 点 = 1,000,000 单位），不经过浮点。
 */
export type StudentPlanState =
  | "none" // 还没有开通套餐
  | "expired" // 套餐已过期
  | "exhausted" // 套餐总点数和加油包都用完了
  | "expiring" // 7 天内到期
  | "week_exhausted" // 本周额度用完，加油包也没有
  | "low" // 套餐总点数只剩 10% 及以下
  | "active";

export interface StudentPlanSummary {
  state: StudentPlanState;
  planName: string | null;
  level: number | null;
  expiresAt: string | null;
  /** 距到期还有几整天（向上取整，到期当天是 0）；没有到期时间时为 null。 */
  daysLeft: number | null;
  remainingUnits: string;
  issuedUnits: string;
  /** 套餐总点数剩余的百分比，0 到 100 的整数；没发过点数时为 null。 */
  remainingPercent: number | null;
  weekRemainingUnits: string | null;
  weekLimitUnits: string | null;
}

export const EXPIRING_WITHIN_DAYS = 7;
export const LOW_POINTS_PERCENT = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

const isUnits = (value: string | null | undefined): value is string =>
  typeof value === "string" && /^\d+$/.test(value);
const units = (value: string | null | undefined) => (isUnits(value) ? BigInt(value) : BigInt(0));

export function summarizeStudentPlan(snapshot: PlanSnapshot, now: Date = new Date()): StudentPlanSummary {
  const issued = units(snapshot.base?.issued_units);
  const remaining = units(snapshot.base?.available_units);
  const addon = units(snapshot.totals?.addon_available_units);
  const expiresMs = snapshot.expires_at ? Date.parse(snapshot.expires_at) : Number.NaN;
  const daysLeft = Number.isNaN(expiresMs) ? null : Math.max(0, Math.ceil((expiresMs - now.getTime()) / DAY_MS));
  const remainingPercent = issued > BigInt(0) ? Number((remaining * BigInt(100)) / issued) : null;
  const week = snapshot.week;

  const base: Omit<StudentPlanSummary, "state"> = {
    planName: snapshot.plan?.name ?? null,
    level: snapshot.plan?.level ?? null,
    expiresAt: snapshot.expires_at,
    daysLeft,
    remainingUnits: isUnits(snapshot.base?.available_units) ? snapshot.base.available_units : "0",
    issuedUnits: isUnits(snapshot.base?.issued_units) ? snapshot.base.issued_units : "0",
    remainingPercent,
    weekRemainingUnits: week && isUnits(week.remaining_units) ? week.remaining_units : null,
    weekLimitUnits: week && isUnits(week.limit_units) ? week.limit_units : null,
  };

  if (snapshot.status === "none") return { ...base, state: "none" };
  if (snapshot.status === "expired") return { ...base, state: "expired" };

  const nothingLeft = remaining === BigInt(0) && addon === BigInt(0);
  if (nothingLeft) return { ...base, state: "exhausted" };
  if (daysLeft !== null && daysLeft <= EXPIRING_WITHIN_DAYS) return { ...base, state: "expiring" };
  if (week && units(week.remaining_units) === BigInt(0) && addon === BigInt(0)) {
    return { ...base, state: "week_exhausted" };
  }
  // 用整数乘法比较，不先取整：剩 10.1% 不算「不足 10%」。
  if (issued > BigInt(0) && remaining * BigInt(100) <= issued * BigInt(LOW_POINTS_PERCENT)) {
    return { ...base, state: "low" };
  }
  return { ...base, state: "active" };
}

/** 需要管理员动手的状态排前面，正常使用的排后面；停用的账号单独放最后。 */
const ATTENTION_ORDER: Record<StudentPlanState, number> = {
  none: 0,
  exhausted: 1,
  expired: 2,
  expiring: 3,
  week_exhausted: 4,
  low: 5,
  active: 6,
};

export function attentionRank(state: StudentPlanState, disabled: boolean): number {
  return disabled ? 100 : ATTENTION_ORDER[state];
}

/** 排在「需要处理」里的状态（不含已停用的账号）。 */
export function needsAction(state: StudentPlanState): boolean {
  return state !== "active" && state !== "low" && state !== "week_exhausted";
}

export interface OverviewStudent {
  id: string;
  username: string;
  disabled?: boolean;
}

export interface StudentOverviewRow {
  id: string;
  username: string;
  disabled: boolean;
  /** 没有读到套餐信息（接口失败，或停用的账号不在套餐列表里）时为 null。 */
  summary: StudentPlanSummary | null;
}

export interface OverviewCounts {
  students: number;
  disabled: number;
  /** 套餐还在有效期内的学生（含点数快用完的），不含已停用的账号。 */
  plansInForce: number;
  /** 一个套餐都没开通过的学生，不含已停用的账号。 */
  withoutPlan: number;
  /** 需要管理员动手的学生，不含已停用的账号。 */
  needAction: number;
}

const UNKNOWN_RANK = 50;

/** 每位学生一行，需要处理的排前面，同一档里按用户名排。 */
export function buildOverviewRows(
  students: readonly OverviewStudent[],
  snapshots: ReadonlyMap<string, PlanSnapshot> | null,
  now: Date = new Date(),
): StudentOverviewRow[] {
  const rows = students.map((student): StudentOverviewRow => {
    const snapshot = snapshots?.get(student.id);
    return {
      id: student.id,
      username: student.username,
      disabled: Boolean(student.disabled),
      summary: snapshot ? summarizeStudentPlan(snapshot, now) : null,
    };
  });
  const rank = (row: StudentOverviewRow) =>
    row.disabled ? attentionRank("active", true) : row.summary ? attentionRank(row.summary.state, false) : UNKNOWN_RANK;
  return rows.sort((a, b) => rank(a) - rank(b) || a.username.localeCompare(b.username));
}

export function countOverview(rows: readonly StudentOverviewRow[]): OverviewCounts {
  const enabled = rows.filter((row) => !row.disabled);
  const states = enabled.flatMap((row) => (row.summary ? [row.summary.state] : []));
  return {
    students: rows.length,
    disabled: rows.length - enabled.length,
    plansInForce: states.filter((state) => state !== "none" && state !== "expired").length,
    withoutPlan: states.filter((state) => state === "none").length,
    needAction: states.filter(needsAction).length,
  };
}
