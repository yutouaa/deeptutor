import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AdminOverviewPage from "@/app/(admin)/admin/page";
import type { PlanSnapshot } from "@/features/plans/types";

// 管理员总览：每位学生的套餐、剩余点数和到期时间，需要处理的排在最前，
// 待核对的扣点和被自动停用的计量器单独提示。网络请求换成假的，页面本身是真的。

const mocks = vi.hoisted(() => ({
  listUsers: vi.fn(),
  fetchAdminPlans: vi.fn(),
  fetchPendingAttempts: vi.fn(),
  fetchDisabledMeters: vi.fn(),
}));

vi.mock("@/lib/admin-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin-api")>()),
  listUsers: () => mocks.listUsers(),
}));

vi.mock("@/features/plans/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/plans/api")>()),
  fetchAdminPlans: () => mocks.fetchAdminPlans(),
  fetchPendingAttempts: () => mocks.fetchPendingAttempts(),
  fetchDisabledMeters: () => mocks.fetchDisabledMeters(),
}));

const { fill, i18n } = vi.hoisted(() => {
  const fill = (key: string, options?: Record<string, string | number>) =>
    options ? key.replace(/\{\{(\w+)\}\}/g, (_match, name) => String(options[name] ?? "")) : key;
  return { fill, i18n: { language: "en", t: fill } };
});

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: fill, i18n }),
}));

const NOW = new Date("2026-12-12T08:00:00Z");
const POINT = 1_000_000;
const units = (points: number) => String(points * POINT);
const daysFromNow = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString();

function snapshot({
  status = "active",
  issued = 800,
  available = 500,
  expiresInDays = 20,
}: { status?: PlanSnapshot["status"]; issued?: number; available?: number; expiresInDays?: number } = {}): PlanSnapshot {
  const none = status === "none";
  return {
    account_id: "x",
    addons: [],
    base: {
      issued_units: units(none ? 0 : issued),
      consumed_units: "0",
      reserved_units: "0",
      expired_units: "0",
      available_units: units(none ? 0 : available),
      pending_units: "0",
    },
    entitlement_revision: 1,
    expires_at: none ? null : daysFromNow(expiresInDays),
    next_reset_at: null,
    period_id: "p",
    plan: none ? null : { template_id: "t", version: 1, name: "月卡 进阶版", level: 2, total_units: units(issued), weekly_units: units(250), duration_days: 30, models: [] },
    started_at: null,
    status,
    totals: {
      addon_available_units: "0",
      held_units: "0",
      pending_units: "0",
      normal_available_units: units(none ? 0 : available),
      admission_available_units: units(none ? 0 : available),
    },
    updated_at: NOW.toISOString(),
    week: none
      ? null
      : { index: 0, started_at: NOW.toISOString(), expires_at: daysFromNow(7), limit_units: units(250), consumed_units: "0", reserved_units: "0", remaining_units: units(250), pending_units: "0" },
  } as unknown as PlanSnapshot;
}

const USERS = [
  { id: "a1", username: "admin", role: "admin", created_at: "2026-12-01T00:00:00Z", preset: "standard" },
  { id: "u1", username: "xiaoming", role: "user", created_at: "2026-12-01T00:00:00Z", preset: "student" },
  { id: "u2", username: "chenjie", role: "user", created_at: "2026-12-02T00:00:00Z", preset: "student" },
  { id: "u3", username: "lihua", role: "user", created_at: "2026-12-03T00:00:00Z", preset: "student" },
  { id: "u4", username: "student2", role: "user", created_at: "2026-12-04T00:00:00Z", preset: "student", disabled: true },
];

// 默认就是「上线前清单」已经做完的状态：有能卖的模型、有启用的套餐模板，清单不出现。
const READY_SETUP = {
  templates: [{ template_id: "base", version: 1, revision: 1, kind: "plan", name: "月卡", enabled: true }],
  models: [{ profile_id: "p", model_id: "m", model: "m", available_meter_ids: ["relay_chat_v1"] }],
};

function plans() {
  return {
    ...READY_SETUP,
    accounts: [
      { account_id: "u1", username: "xiaoming", snapshot: snapshot() },
      { account_id: "u2", username: "chenjie", snapshot: snapshot({ status: "none" }) },
      { account_id: "u3", username: "lihua", snapshot: snapshot({ available: 0 }) },
    ],
  };
}

async function mount() {
  await act(async () => {
    render(<AdminOverviewPage />);
  });
  await waitFor(() => expect(screen.queryByText("Loading users…")).toBeNull());
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  mocks.listUsers.mockReset().mockResolvedValue(USERS);
  mocks.fetchAdminPlans.mockReset().mockResolvedValue(plans());
  mocks.fetchPendingAttempts.mockReset().mockResolvedValue([]);
  mocks.fetchDisabledMeters.mockReset().mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the admin overview", () => {
  it("lists each student with what needs action first and a disabled account last", async () => {
    await mount();

    const cards = screen.getAllByRole("listitem");
    expect(cards.map((card) => card.querySelector("span")?.textContent)).toEqual([
      "chenjie", // no plan
      "lihua", // points used up
      "xiaoming", // in use
      "student2", // disabled
    ]);
    expect(within(cards[0]).getByText("No plan yet")).toBeTruthy();
    expect(within(cards[1]).getByText("Points used up")).toBeTruthy();
    expect(within(cards[2]).getByText("Plan in use")).toBeTruthy();
    expect(within(cards[3]).getByText("Account disabled")).toBeTruthy();
    // The administrator's own account is not a student.
    expect(screen.queryByText("admin")).toBeNull();
  });

  it("shows the plan, the points left and the expiry of a student who has one", async () => {
    await mount();

    const card = screen.getByText("xiaoming").closest("li") as HTMLElement;
    expect(card.textContent).toContain("月卡 进阶版");
    expect(card.textContent).toContain("Plan level 2");
    expect(card.textContent).toContain("20 days left");
    expect(card.textContent).toContain("500 of 800 points left");
    expect(card.textContent).toContain("This week 250 of 250");
  });

  it("sends each student to the plan page that fits their state", async () => {
    await mount();

    const card = (name: string) => screen.getByText(name).closest("li")!;
    const link = (name: string) => card(name).querySelector<HTMLAnchorElement>('a[href^="/admin/plans"]')!;
    expect(link("chenjie").textContent).toBe("Set up a plan");
    expect(link("lihua").textContent).toBe("Add points or renew");
    expect(link("xiaoming").textContent).toBe("Plan details");
    expect(link("xiaoming").getAttribute("href")).toBe("/admin/plans?account=u1");
    // A disabled account has nothing to set up.
    expect(link("student2")).toBeNull();
    // Every name, disabled or not, opens everything about that student.
    expect(screen.getByRole("link", { name: "xiaoming" }).getAttribute("href")).toBe("/admin/data/u1");
    expect(screen.getByRole("link", { name: "student2" }).getAttribute("href")).toMatch(/^\/admin\/data\//);
  });

  it("counts students, plans in force and what needs action", async () => {
    await mount();

    const tile = (label: string) => screen.getByText(label).parentElement as HTMLElement;
    expect(tile("Student users").textContent).toContain("4");
    expect(tile("Student users").textContent).toContain("1 disabled");
    expect(tile("Plans in force").textContent).toContain("2");
    expect(tile("Plans in force").textContent).toContain("1 without a plan");
    // chenjie has no plan and lihua used theirs up.
    expect(tile("Needs action").textContent).toContain("2");
  });

  it("says plainly that nothing needs attention when nothing does", async () => {
    await mount();

    expect(screen.getByText("No point deductions are waiting and no meters are switched off.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("warns about unsettled point deductions and automatically disabled meters, with a link to each", async () => {
    mocks.fetchPendingAttempts.mockResolvedValue([{ attempt_id: "a" }, { attempt_id: "b" }]);
    mocks.fetchDisabledMeters.mockResolvedValue([{ meter_id: "m" }]);
    await mount();
    // One of them is singular on purpose: "1 meters" reads wrong.

    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(2);
    expect(alerts[0].textContent).toContain("2 point deductions are waiting to be reconciled.");
    expect(within(alerts[0]).getByRole("link", { name: "Go and check" }).getAttribute("href")).toBe("/admin/plans?tab=pending");
    expect(alerts[1].textContent).toContain("1 meter was switched off automatically.");
    expect(within(alerts[1]).getByRole("link", { name: "Go and restore" }).getAttribute("href")).toBe("/admin/plans?tab=meters");
    expect(screen.queryByText("No point deductions are waiting and no meters are switched off.")).toBeNull();
  });

  it("still lists the accounts when the plan data cannot be read, and does not claim all is well", async () => {
    mocks.fetchAdminPlans.mockRejectedValue(new Error("boom"));
    mocks.fetchPendingAttempts.mockRejectedValue(new Error("boom"));
    await mount();

    expect(screen.getByText("Plan information could not be loaded, so only the accounts are shown.")).toBeTruthy();
    expect(screen.getByText("Pending reconciliations and meters could not be read just now.")).toBeTruthy();
    expect(screen.queryByText("No point deductions are waiting and no meters are switched off.")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(screen.getAllByText("Plan status unavailable").length).toBeGreaterThan(0);
    const tile = (label: string) => screen.getByText(label).parentElement as HTMLElement;
    expect(tile("Plans in force").textContent).toContain("—");
    expect(tile("Needs action").textContent).toContain("—");
  });

  it("reports an account list that cannot be loaded", async () => {
    mocks.listUsers.mockRejectedValue(new Error("nope"));
    await mount();

    expect(screen.getByRole("alert").textContent).toContain("Failed to load users");
  });

  it("keeps the numbers and the students on screen while it reads them again", async () => {
    await mount();
    let answer: (users: unknown) => void = () => undefined;
    mocks.listUsers.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

    expect(screen.getByRole("button", { name: "Refresh" })).toHaveProperty("disabled", true);
    expect(screen.queryByText("Loading users…")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(4);

    await act(async () => answer(USERS.slice(0, 2)));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Refresh" })).toHaveProperty("disabled", false);
  });

  it("says the numbers are from last time when reading them again fails, and recovers on retry", async () => {
    await mount();
    mocks.listUsers.mockRejectedValueOnce(new Error("nope"));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Refresh" })));

    expect(screen.getByRole("alert").textContent).toContain("Failed to load users");
    // The students are not replaced by an empty list that would read as "nobody signed up".
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(screen.getByText("Last confirmed snapshot")).toBeTruthy();

    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Retry" })));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Last confirmed snapshot")).toBeNull();
  });

  it("shows no getting-started checklist once the setup is done", async () => {
    await mount();

    expect(screen.queryByRole("region", { name: "Get ready for your first students" })).toBeNull();
  });

  it("walks a new admin through the setup when nothing is set up yet", async () => {
    mocks.listUsers.mockResolvedValue([USERS[0]]);
    mocks.fetchAdminPlans.mockResolvedValue({ templates: [], models: [], accounts: [] });
    await mount();

    const checklist = screen.getByRole("region", { name: "Get ready for your first students" });
    const steps = within(checklist).getAllByRole("listitem");
    expect(steps.map((step) => step.getAttribute("data-done"))).toEqual(["false", "false", "false", "false"]);
    expect(steps[0].textContent).toContain("1. Add a model that can be sold to students");
    expect(within(steps[0]).getByRole("link", { name: "Open model settings" }).getAttribute("href")).toBe("/settings/llm");
    expect(within(steps[1]).getByRole("link", { name: "Open plans" }).getAttribute("href")).toBe("/admin/plans");
    expect(within(steps[2]).getByRole("link", { name: "Open students" }).getAttribute("href")).toBe("/admin/users");
  });

  it("ticks off what is done and points at the plans page when models exist but cannot be sold", async () => {
    mocks.fetchAdminPlans.mockResolvedValue({
      ...plans(),
      models: [],
      unavailable_models: [{ profile_id: "p", model_id: "m", model: "m", reason: "Declare this model's context window to sell it" }],
    });
    await mount();

    const checklist = screen.getByRole("region", { name: "Get ready for your first students" });
    const steps = within(checklist).getAllByRole("listitem");
    expect(steps.map((step) => step.getAttribute("data-done"))).toEqual(["false", "true", "true", "true"]);
    expect(within(steps[0]).getByRole("link", { name: "See why models cannot be sold" }).getAttribute("href")).toBe("/admin/plans");
    // A finished step has nothing left to open.
    expect(within(steps[1]).queryByRole("link")).toBeNull();
  });

  it("leaves the checklist out when the plan data cannot be read, rather than guessing", async () => {
    mocks.fetchAdminPlans.mockRejectedValue(new Error("boom"));
    await mount();

    expect(screen.queryByRole("region", { name: "Get ready for your first students" })).toBeNull();
  });
});
