import { describe, expect, it } from "vitest";
import type { PlanSnapshot } from "@/features/plans/types";
import {
  QUOTA_TIGHT_PERCENT,
  percentLeft,
  quotaBlocksSending,
  quotaView,
} from "@/features/student-shell/quota";
import { formatQuotaDate, intlLocale, quotaBadge, quotaMessage } from "@/features/student-shell/quota-copy";

const pool = (issued: string, consumed: string, reserved = "0") => ({
  issued_units: issued,
  consumed_units: consumed,
  reserved_units: reserved,
  expired_units: "0",
  available_units: String(BigInt(issued) - BigInt(consumed) - BigInt(reserved)),
  pending_units: "0",
});

function snapshot(overrides: Partial<PlanSnapshot> = {}): PlanSnapshot {
  const base = pool("1000", "100");
  return {
    account_id: "student",
    updated_at: "2026-12-04T00:00:00Z",
    status: "active",
    period_id: "p1",
    entitlement_revision: 1,
    plan: {
      template_id: "t",
      version: 1,
      name: "Standard",
      level: 1,
      total_units: "1000",
      weekly_units: "250",
      duration_days: 30,
      models: [],
    },
    started_at: "2026-12-01T00:00:00Z",
    expires_at: "2027-01-01T00:00:00Z",
    next_reset_at: "2026-12-07T16:00:00Z",
    base,
    week: {
      limit_units: "250",
      consumed_units: "50",
      reserved_units: "0",
      pending_units: "0",
      remaining_units: "200",
    },
    addons: [],
    totals: {
      addon_available_units: "0",
      held_units: "0",
      pending_units: "0",
      normal_available_units: "200",
      admission_available_units: "200",
    },
    ...overrides,
  } as PlanSnapshot;
}

describe("percentLeft", () => {
  it("rounds down but never shows a remainder as zero", () => {
    expect(percentLeft(BigInt(1), BigInt(1000))).toBe(1);
    expect(percentLeft(BigInt(999), BigInt(1000))).toBe(99);
    expect(percentLeft(BigInt(0), BigInt(1000))).toBe(0);
    expect(percentLeft(BigInt(1000), BigInt(1000))).toBe(100);
  });

  it("says nothing when there is no total to measure against", () => {
    expect(percentLeft(null, BigInt(10))).toBeNull();
    expect(percentLeft(BigInt(5), null)).toBeNull();
    expect(percentLeft(BigInt(5), BigInt(0))).toBeNull();
  });
});

describe("quotaView", () => {
  it("is plentiful while both the plan and the week have room", () => {
    const view = quotaView(snapshot());
    expect(view).toMatchObject({ state: "ok", totalPercent: 90, weekPercent: 80, planName: "Standard" });
    expect(quotaBlocksSending(view!.state)).toBe(false);
  });

  it("warns when either allowance drops under the line", () => {
    const week = { limit_units: "250", consumed_units: "230", reserved_units: "0", pending_units: "0", remaining_units: "20" };
    const view = quotaView(snapshot({ week } as Partial<PlanSnapshot>));
    expect(view?.weekPercent).toBeLessThan(QUOTA_TIGHT_PERCENT);
    expect(view?.state).toBe("tight");
    expect(quotaBlocksSending("tight")).toBe(false);
  });

  it("counts add-ons toward the total", () => {
    const view = quotaView(
      snapshot({
        addons: [{ grant_id: "g", name: "Top-up", version: 1, expires_at: null, ...pool("500", "0") }] as never,
      }),
    );
    // 900 + 500 left of 1000 + 500 issued.
    expect(view?.totalPercent).toBe(93);
  });

  it("reports the plan used up", () => {
    const view = quotaView(
      snapshot({
        base: pool("1000", "1000"),
        totals: { addon_available_units: "0", held_units: "0", pending_units: "0", normal_available_units: "0", admission_available_units: "0" },
      }),
    );
    expect(view?.state).toBe("total_exhausted");
    expect(quotaBlocksSending(view!.state)).toBe(true);
  });

  it("reports the week used up while the plan still has points", () => {
    const view = quotaView(
      snapshot({
        week: { limit_units: "250", consumed_units: "250", reserved_units: "0", pending_units: "0", remaining_units: "0" },
        totals: { addon_available_units: "0", held_units: "0", pending_units: "0", normal_available_units: "0", admission_available_units: "0" },
      } as Partial<PlanSnapshot>),
    );
    expect(view?.state).toBe("week_exhausted");
    expect(view?.resetAt).toBe("2026-12-07T16:00:00Z");
  });

  it("calls it settling, not exhausted, while a reply still holds the points", () => {
    const view = quotaView(
      snapshot({
        base: pool("1000", "100", "900"),
        week: { limit_units: "250", consumed_units: "50", reserved_units: "200", pending_units: "0", remaining_units: "0" },
        totals: { addon_available_units: "0", held_units: "900", pending_units: "0", normal_available_units: "0", admission_available_units: "0" },
      } as Partial<PlanSnapshot>),
    );
    expect(view?.state).toBe("held");
  });

  it("handles no plan, an expired plan and a snapshot not loaded yet", () => {
    expect(quotaView(snapshot({ status: "none", plan: null, expires_at: null }))?.state).toBe("none");
    expect(quotaView(snapshot({ status: "expired" }))?.state).toBe("expired");
    expect(quotaView(null)).toBeNull();
    expect(quotaBlocksSending("none")).toBe(true);
    expect(quotaBlocksSending("expired")).toBe(true);
  });

  it("falls back to settling when the server sends something unreadable", () => {
    const broken = snapshot({
      totals: { addon_available_units: "0", held_units: "0", pending_units: "0", normal_available_units: "0", admission_available_units: "oops" },
    });
    expect(quotaView(broken)?.state).toBe("held");
  });
});

describe("quota copy", () => {
  const t = ((key: string, options?: Record<string, string>) =>
    options ? key.replace(/\{\{(\w+)\}\}/g, (_m, name) => options[name] ?? "") : key) as never;

  it("always points to the administrator, never to a payment page", () => {
    for (const state of ["none", "expired", "total_exhausted"] as const) {
      const message = quotaMessage({ state, planName: null, totalPercent: 0, weekPercent: 0, expiresAt: null, resetAt: null }, t, "en");
      expect(message).toMatch(/administrator/i);
    }
  });

  it("names the weekday the week comes back, and stays quiet while there is quota", () => {
    const week = quotaMessage(
      { state: "week_exhausted", planName: null, totalPercent: 50, weekPercent: 0, expiresAt: null, resetAt: "2026-12-07T04:00:00Z" },
      t,
      "en",
    );
    expect(week).toContain("It comes back on");
    expect(week).toMatch(/Sunday|Monday/);
    // The date and the hour are there too, so "Sunday" on a Sunday is not a riddle.
    expect(week).toMatch(/Dec/);
    expect(week).toMatch(/\d{1,2}:\d{2}/);
    const ok = { state: "ok", planName: null, totalPercent: 90, weekPercent: 90, expiresAt: null, resetAt: null } as const;
    expect(quotaMessage(ok, t, "en")).toBeNull();
    expect(quotaMessage({ ...ok, state: "tight" }, t, "en")).toBeNull();
  });

  it("sends the student to the administrator when the held points will not clear by themselves", () => {
    const pending = quotaView(
      snapshot({
        base: pool("1000", "100", "900"),
        week: { limit_units: "250", consumed_units: "50", reserved_units: "200", pending_units: "200", remaining_units: "0" },
        totals: { addon_available_units: "0", held_units: "900", pending_units: "900", normal_available_units: "0", admission_available_units: "0" },
      } as Partial<PlanSnapshot>),
    );
    expect(pending?.state).toBe("held");
    expect(pending?.stuck).toBe(true);
    expect(quotaMessage(pending!, t, "en")).toContain("contact the administrator");
    // A reply that is only still streaming is not stuck: waiting does clear it.
    const streaming = quotaView(
      snapshot({
        base: pool("1000", "100", "900"),
        week: { limit_units: "250", consumed_units: "50", reserved_units: "200", pending_units: "0", remaining_units: "0" },
        totals: { addon_available_units: "0", held_units: "900", pending_units: "0", normal_available_units: "0", admission_available_units: "0" },
      } as Partial<PlanSnapshot>),
    );
    expect(streaming?.stuck).toBe(false);
    expect(quotaMessage(streaming!, t, "en")).toContain("Try again in a moment");
  });

  it("has a badge for every state", () => {
    for (const state of ["ok", "tight", "week_exhausted", "total_exhausted", "expired", "none", "held"] as const) {
      expect(quotaBadge(state, t)).not.toBe("");
    }
  });

  it("formats dates in the interface language", () => {
    expect(formatQuotaDate("2026-12-31T12:00:00Z", "en")).toContain("2026");
    expect(formatQuotaDate("not a date", "en")).toBeNull();
    expect(formatQuotaDate(null, "en")).toBeNull();
    expect(intlLocale("zh")).toBe("zh-CN");
    expect(intlLocale("zh-tw")).toBe("zh-TW");
    expect(intlLocale(undefined)).toBe("en-US");
    expect(intlLocale("de")).toBe("de");
  });
});
