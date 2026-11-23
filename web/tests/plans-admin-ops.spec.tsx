import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { MetersPanel, PendingPanel, UsagePanel } from "@/features/plans/AdminOps";
import { formatCny } from "@/features/plans/api";

const mocks = vi.hoisted(() => ({
  pending: vi.fn(), resolve: vi.fn(), reconcile: vi.fn(), meters: vi.fn(), restore: vi.fn(),
  summary: vi.fn(), attempts: vi.fn(), relays: vi.fn(),
}));
const translate = (key: string) => key;
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: translate, i18n: { language: "en" } }) }));
vi.mock("@/features/plans/api", async original => ({
  ...(await original<typeof import("@/features/plans/api")>()),
  fetchPendingAttempts: mocks.pending, resolvePendingAttempt: mocks.resolve, reconcileOperation: mocks.reconcile,
  fetchDisabledMeters: mocks.meters, restoreMeter: mocks.restore,
  fetchUsageSummary: mocks.summary, fetchUsageAttempts: mocks.attempts, fetchRelayStatus: mocks.relays,
}));

const row = {
  attempt_id: "attempt-1", operation_id: "op-1", account_id: "student", username: "Learner",
  profile_id: "relay-a", model_id: "tutor", meter_id: "relay_chat_v1:relay-a:tutor", reason: "stream_interrupted",
  upper_bound_units: "12000000", created_at: "2026-11-20T00:00:00Z", sent_at: null,
};
const bucket = { calls: 2, settled: 1, released: 0, pending: 1, running: 0, consumed_units: "5000000", cost_cny: null };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pending.mockResolvedValue([row]);
  mocks.resolve.mockResolvedValue({ status: "released" });
  mocks.meters.mockResolvedValue([{ meter_id: "relay_chat_v1:relay-a:tutor", reason: "thinking_not_disabled" }]);
  mocks.restore.mockResolvedValue({ restored: true });
  mocks.summary.mockResolvedValue({ group_by: "account", currency: "CNY", total: bucket, groups: [{ ...bucket, key: "student", label: "Learner" }] });
  mocks.attempts.mockResolvedValue({ total: 0, currency: "CNY", items: [] });
  mocks.relays.mockResolvedValue([]);
});

it("resolves one pending attempt only after an action and a reason", async () => {
  render(<PendingPanel />);
  fireEvent.click(await screen.findByRole("button", { name: "Resolve manually" }));
  const dialog = await screen.findByRole("dialog", { name: "Resolve pending attempt" });
  const confirm = within(dialog).getByRole("button", { name: "Confirm" });
  expect(confirm).toBeDisabled();
  fireEvent.click(within(dialog).getByLabelText("Charge the reserved upper bound"));
  fireEvent.change(within(dialog).getByLabelText("Reason (required)"), { target: { value: "上游已计费" } });
  fireEvent.click(confirm);
  await waitFor(() => expect(mocks.resolve).toHaveBeenCalledWith("attempt-1", "charge_upper_bound", "上游已计费"));
  expect(mocks.pending).toHaveBeenCalledTimes(2);
});

it("restores a disabled meter with a reason", async () => {
  render(<MetersPanel />);
  fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
  const dialog = await screen.findByRole("dialog", { name: "Restore meter" });
  fireEvent.change(within(dialog).getByLabelText("Reason (required)"), { target: { value: "已核对" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(mocks.restore).toHaveBeenCalledWith("relay_chat_v1:relay-a:tutor", "已核对"));
});

it("shows unknown cost instead of zero", async () => {
  render(<UsagePanel />);
  expect((await screen.findAllByText("Unknown cost")).length).toBeGreaterThan(0);
  expect(screen.queryByText("¥0")).toBeNull();
  expect(formatCny(null, "未知")).toBe("未知");
  expect(formatCny("0.000000", "未知")).toBe("¥0");
  expect(formatCny("1.250000", "未知")).toBe("¥1.25");
});
