import type { PlanSnapshot } from "@/features/plans/types";

/**
 * What a student sees of their plan: percentages and dates, never points or
 * tokens. The numbers come from the same server snapshot that admits a turn
 * (`/api/plans/me`); this module only turns them into one of a few states.
 */
export type QuotaState =
  /** Plenty left. */
  | "ok"
  /** Under the warning line on the total or the weekly allowance. */
  | "tight"
  /** The weekly allowance is gone; it comes back at `resetAt`. */
  | "week_exhausted"
  /** The whole plan is used up. */
  | "total_exhausted"
  | "expired"
  /** No plan yet. */
  | "none"
  /** Nothing is spendable right now only because a reply is still settling. */
  | "held";

export interface QuotaView {
  state: QuotaState;
  planName: string | null;
  /** Share of the whole plan (plus add-ons) still unspent, 0-100. */
  totalPercent: number | null;
  /** Share of this week's allowance still unspent, 0-100. */
  weekPercent: number | null;
  expiresAt: string | null;
  /** When the weekly allowance refills, if it ever will before the plan ends. */
  resetAt: string | null;
  /**
   * Only for `held`: part of the points sit in a call whose final usage never
   * arrived. That does not clear by itself; the administrator has to settle it.
   */
  stuck?: boolean;
}

/** Below this share the card turns yellow. */
export const QUOTA_TIGHT_PERCENT = 20;

const WHOLE_NUMBER = /^\d+$/;

function units(value: string | null | undefined): bigint | null {
  return typeof value === "string" && WHOLE_NUMBER.test(value) ? BigInt(value) : null;
}

const ZERO = BigInt(0);
const HUNDRED = BigInt(100);

/** Whole-number share left; any remainder shows as at least 1, never as 0. */
export function percentLeft(
  available: bigint | null,
  total: bigint | null,
): number | null {
  if (available === null || total === null || total <= ZERO) return null;
  if (available <= ZERO) return 0;
  if (available >= total) return 100;
  return Math.max(1, Number((available * HUNDRED) / total));
}

function sum(values: Array<bigint | null>): bigint | null {
  let total = ZERO;
  for (const value of values) {
    if (value === null) return null;
    total += value;
  }
  return total;
}

export function quotaView(snapshot: PlanSnapshot | null | undefined): QuotaView | null {
  if (!snapshot) return null;
  const planName = snapshot.plan?.name ?? null;
  const base = {
    planName,
    totalPercent: null,
    weekPercent: null,
    expiresAt: snapshot.expires_at ?? null,
    resetAt: null,
  };
  if (snapshot.status === "none") return { ...base, state: "none", expiresAt: null };
  if (snapshot.status === "expired") return { ...base, state: "expired" };

  const issued = sum([units(snapshot.base.issued_units), ...snapshot.addons.map((a) => units(a.issued_units))]);
  const available = sum([units(snapshot.base.available_units), ...snapshot.addons.map((a) => units(a.available_units))]);
  const totalPercent = percentLeft(available, issued);
  const weekLimit = units(snapshot.week?.limit_units);
  const weekRemaining = units(snapshot.week?.remaining_units);
  const weekPercent = percentLeft(weekRemaining, weekLimit);
  const view = {
    ...base,
    totalPercent,
    weekPercent,
    resetAt: snapshot.next_reset_at ?? null,
  };

  const admission = units(snapshot.totals.admission_available_units);
  if (admission === null) return { ...view, state: "held" };
  if (admission === ZERO) {
    const consumed = units(snapshot.base.consumed_units);
    const baseIssued = units(snapshot.base.issued_units);
    if (consumed !== null && baseIssued !== null && consumed >= baseIssued) {
      return { ...view, state: "total_exhausted" };
    }
    const weekConsumed = units(snapshot.week?.consumed_units);
    if (weekConsumed !== null && weekLimit !== null && weekConsumed >= weekLimit) {
      return { ...view, state: "week_exhausted" };
    }
    // Something is still reserved by a reply that has not settled. Pending
    // points are held until an administrator settles them, so waiting is no use.
    const pending = units(snapshot.totals.pending_units);
    return { ...view, state: "held", stuck: pending !== null && pending > ZERO };
  }

  const lowest = Math.min(totalPercent ?? 100, weekPercent ?? 100);
  return { ...view, state: lowest < QUOTA_TIGHT_PERCENT ? "tight" : "ok" };
}

/** States in which sending is refused, as opposed to merely running low. */
export function quotaBlocksSending(state: QuotaState): boolean {
  return state !== "ok" && state !== "tight";
}
