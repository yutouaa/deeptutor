import { act, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import MyPlanSection from "@/features/plans/MyPlanPanel";
import { PlanAdmissionStatus } from "@/features/plans/MyPlanSection";
import zh from "../locales/zh/app.json";
const snapshot = {
  account_id: "student", updated_at: "2026-10-13T00:00:00Z", status: "active" as const,
  period_id: "original-period", entitlement_revision: 7,
  plan: { template_id: "base", version: 1, revision: 1, kind: "plan" as const, name: "Starter", enabled: true, level: 1, total_units: "100000000", weekly_units: "30000000", grant_units: null, duration_days: 30, models: [{ profile_id: "profile", model_id: "tutor", meter_id: "trusted", rates_units: { input: "1000000", output: "2000000", cache_read: "0", cache_write: "300000", reasoning: "4000000" } }], price: null, currency: "CNY" as const },
  started_at: "2026-10-01T00:00:00Z", expires_at: "2026-10-31T00:00:00Z", next_reset_at: null,
  base: { issued_units: "100000000", consumed_units: "20000000", reserved_units: "10000000", expired_units: "0", available_units: "70000000", pending_units: "10000000" },
  week: { index: 1, started_at: "2026-10-08T00:00:00Z", expires_at: "2026-10-15T00:00:00Z", limit_units: "30000000", consumed_units: "20000000", reserved_units: "10000000", remaining_units: "0", pending_units: "10000000" },
  addons: [{ grant_id: "grant-1", template_id: "addon", version: 1, name: "Standard add-on", granted_at: "2026-10-12T00:00:00Z", expires_at: "2026-10-31T00:00:00Z", issued_units: "5000000", consumed_units: "0", reserved_units: "0", expired_units: "0", available_units: "5000000", pending_units: "0" }],
  totals: { addon_available_units: "5000000", held_units: "10000000", pending_units: "10000000", normal_available_units: "0", admission_available_units: "5000000" },
};
const mocks = vi.hoisted(() => ({ me: vi.fn(), settlement: vi.fn(), zh: false }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => mocks.zh ? (zh as Record<string, string>)[key] ?? key : key, i18n: { language: mocks.zh ? "zh" : "en" } }) }));
vi.mock("@/hooks/useAuthStatus", () => ({ useAuthStatus: () => ({ enabled: true, authenticated: true, isAdmin: false, loading: false, statusAvailable: true, userId: "student" }) }));
vi.mock("@/features/plans/api", async original => ({ ...(await original<typeof import("@/features/plans/api")>()), fetchMyPlan: mocks.me, fetchSettlement: mocks.settlement }));
beforeEach(() => { mocks.zh = false; mocks.me.mockResolvedValue(snapshot); mocks.settlement.mockResolvedValue({ state: "settled", consumed_units: "1", held_units: "0", attempts: [] }); });
it("shows one authoritative balance snapshot, separate weekly limit, pending, timezone and no future reset", async () => {
  render(<MyPlanSection />);
  await screen.findByText("Starter · Plan level 1 · v1");
  expect(screen.getByText("Available for admission: 5")).toBeInTheDocument();
  expect(screen.getByText("No further reset before this period expires.")).toBeInTheDocument();
  expect(screen.getByText(/Snapshot updated:/)).toHaveTextContent(Intl.DateTimeFormat().resolvedOptions().timeZone);
  expect(screen.getByText(/Pending reconciliation \(included in reserved\): 10/)).toBeInTheDocument();
  expect(screen.getByText(/Weekly limits do not issue points/)).toBeInTheDocument();
});

it("zero admission caused by held or pending points does not claim consumed exhaustion", async () => {
  mocks.me.mockResolvedValue({ ...snapshot, base: { ...snapshot.base, available_units: "0", consumed_units: "20000000", reserved_units: "80000000" }, totals: { ...snapshot.totals, held_units: "80000000", pending_units: "80000000", admission_available_units: "0" } });
  render(<PlanAdmissionStatus />);
  await screen.findAllByText("Admission points are unavailable. Reservations may still be under review.");
  expect(screen.queryByText("Plan total points are exhausted. A weekly reset does not issue points.")).toBeNull();
  expect(screen.queryByText("Weekly plan allowance is exhausted. Add-ons may still be used.")).toBeNull();
});

it("labels all five model rates in Chinese as points, independently of CNY prices", async () => {
  mocks.zh = true;
  render(<MyPlanSection />);
  const rates = await screen.findByText(/输入费率: 1/);
  expect(rates).toHaveTextContent("输入费率: 1 / 输出费率: 2 / 缓存读取费率: 0 / 缓存写入费率: 0.3 / 推理费率: 4 点/百万Token");
  expect(rates).not.toHaveTextContent(/cache_read|cache_write|reasoning|CNY|元|\$/);
});
it("renders only public model names and point rates without administrative pricing or meter details", async () => {
  const publicModel = { profile_id: "profile", model_id: "tutor", label: "Public tutor name", rates_units: { input: "9007199254740993123456", output: "1" } };
  mocks.me.mockResolvedValueOnce({ ...snapshot, plan: { ...snapshot.plan, models: [publicModel] } });
  render(<MyPlanSection />);
  const rates = await screen.findByText(/Public tutor name/);
  expect(rates).toHaveTextContent("9,007,199,254,740,993.123456");
  expect(rates).toHaveTextContent("0.000001");
  expect(rates).not.toHaveTextContent(/trusted|undefined|price_version|points_per_cny|supplier_model/);
  expect(screen.queryByText(/CNY cost price import/)).toBeNull();
});
it("loading and failed retrieval remain unknown, and retain the last confirmed snapshot", async () => {
  mocks.me.mockRejectedValueOnce(new Error("offline"));
  render(<MyPlanSection />);
  await screen.findByRole("alert");
  expect(screen.getByText("—")).toBeInTheDocument();
  expect(screen.queryByText("Available for admission: 0")).not.toBeInTheDocument();
});
it("DONE alone does not claim final points, and fractional settled points stay exact", async () => {
  mocks.settlement.mockResolvedValueOnce({ state: "running", consumed_units: "0", held_units: "5000000", attempts: [] });
  const mounted = render(<PlanAdmissionStatus operationId="operation-1" replyComplete />);
  await screen.findByText("Reply complete; associated calls are settling…");
  expect(screen.queryByText(/Confirmed points consumed/)).not.toBeInTheDocument();
  mounted.rerender(<PlanAdmissionStatus operationId="operation-2" replyComplete />);
  await screen.findByText("Confirmed points consumed: 0.000001");
  expect(mocks.settlement).toHaveBeenLastCalledWith("operation-2");
});

