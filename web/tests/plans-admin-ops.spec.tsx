import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { MetersPanel, PendingPanel, UsagePanel } from "@/features/plans/AdminOps";
import { ApiError } from "@/shared/api/errors";
import { attemptReasonKey, formatCny, previewErrorKey } from "@/features/plans/api";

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
const bucket = { calls: 2, settled: 1, released: 0, pending: 1, running: 0, waived: 0, waived_unknown: 0, input_tokens: 1200, cached_tokens: 0, output_tokens: 300, consumed_units: "5000000", cost_cny: null };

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

it("explains in plain words why an attempt is pending, keeping the code for the logs", async () => {
  mocks.pending.mockResolvedValue([row, { ...row, attempt_id: "attempt-2", operation_id: "op-2", reason: "brand_new_code" }]);
  render(<PendingPanel />);
  expect(await screen.findByText("The streamed answer was interrupted before the final usage arrived.")).toBeTruthy();
  expect(screen.getByText("stream_interrupted")).toBeTruthy();
  // A code the page has no sentence for is shown as it is, not hidden.
  expect(screen.getByText("brand_new_code")).toBeTruthy();
});

it("tells the administrator what to check before restoring a meter", async () => {
  mocks.meters.mockResolvedValue([{ meter_id: "relay_chat_v1:relay-a:tutor", reason: "raw_token_contract_exceeded" }]);
  render(<MetersPanel />);
  expect(await screen.findByText("The provider reported more tokens than the model's declared context window or output cap.")).toBeTruthy();
  expect(screen.getByText("Check the model's context window in Settings, Models, then restore.")).toBeTruthy();
  expect(screen.getByText("raw_token_contract_exceeded")).toBeTruthy();
});

it("shows unknown cost instead of zero", async () => {
  render(<UsagePanel />);
  expect((await screen.findAllByText("Unknown cost")).length).toBeGreaterThan(0);
  expect(screen.queryByText("¥0")).toBeNull();
  expect(formatCny(null, "未知")).toBe("未知");
  expect(formatCny("0.000000", "未知")).toBe("¥0");
  expect(formatCny("1.250000", "未知")).toBe("¥1.25");
});

it("tells the administrator to save the template again when prices changed after it", () => {
  const stale = new ApiError({ code: "pricing_conflict", message: "", scope: "settings", retryable: false });
  expect(previewErrorKey(stale)).toMatch(/Save the template again/);
  // Any other failure keeps the generic text.
  const other = new ApiError({ code: "plan_overlap", message: "", scope: "settings", retryable: false });
  expect(previewErrorKey(other)).toBe("This account already has an active plan.");
  expect(previewErrorKey(new Error("boom"))).toBe("Failed to load plan preview");
});

it("knows a sentence for every pending reason the server can write", () => {
  for (const code of ["worker_lost", "stale_in_flight", "stream_drain_timeout", "stream_drain_cancelled", "stream_interrupted", "settlement_failed", "server_receipt_missing"]) {
    expect(attemptReasonKey(code)).not.toBeNull();
  }
  expect(attemptReasonKey("not_a_reason")).toBeNull();
  expect(attemptReasonKey(null)).toBeNull();
});

it("keeps the newest usage list when an older request answers late", async () => {
  const item = (model: string) => ({
    attempt_id: model, operation_id: model, account_id: "student", username: "Learner", profile_id: "relay-a", model_id: model, model_name: model, relay_name: "relay-a",
    input_tokens: 1200, cached_tokens: 0, output_tokens: 300, meter_id: "m", status: "settled", upper_bound_units: "1000000", consumed_units: "1000000", cost_cny: "0.01",
    created_at: "2026-11-20T00:00:00Z", settled_at: "2026-11-20T00:01:00Z", pending_reason: null, manual_action: null,
  });
  let answerOld: (value: unknown) => void = () => undefined;
  mocks.attempts
    .mockImplementationOnce(() => new Promise(resolve => { answerOld = resolve; }))
    .mockResolvedValue({ total: 1, currency: "CNY", items: [item("model-new")] });
  render(<UsagePanel />);
  await waitFor(() => expect(mocks.attempts).toHaveBeenCalledTimes(1));

  fireEvent.change(screen.getByLabelText("Group by"), { target: { value: "model" } });
  expect(await screen.findByText("model-new")).toBeInTheDocument();

  // The slow first request finally answers: it must not replace what the newer one showed.
  answerOld({ total: 1, currency: "CNY", items: [item("model-old")] });
  await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled());
  expect(screen.queryByText("model-old")).toBeNull();
  expect(screen.getByText("model-new")).toBeInTheDocument();
});

it("shows the usage totals two to a row on a phone", async () => {
  render(<UsagePanel />);
  const calls = await screen.findByText("Calls", { selector: "dt" });
  expect(calls.parentElement!.parentElement).toHaveClass("grid-cols-2");
});

it("says which calls were dropped when switching relays, and that the student did not pay", async () => {
  const charged = "Switched to another relay; the student was not charged";
  const item = (id: string, waived: boolean, cost: string | null) => ({
    attempt_id: id, operation_id: id, account_id: "student", username: "Learner", profile_id: "relay-a", model_id: id, model_name: id, relay_name: "relay-a",
    input_tokens: waived ? null : 1200, cached_tokens: null, output_tokens: waived ? null : 300, meter_id: "m", status: waived ? "released" : "settled", upper_bound_units: "1000000", consumed_units: waived ? "0" : "1000000",
    cost_cny: cost, created_at: "2026-11-20T00:00:00Z", settled_at: null, pending_reason: null, manual_action: null, waived,
  });
  const { unmount } = render(<UsagePanel />);
  await screen.findByText("Calls", { selector: "dt" });
  expect(screen.queryByText(/dropped when switching relays/)).toBeNull();
  unmount();

  const total = { ...bucket, released: 2, waived: 2, waived_unknown: 1 };
  mocks.summary.mockResolvedValue({ group_by: "account", currency: "CNY", total, groups: [] });
  mocks.attempts.mockResolvedValue({ total: 3, currency: "CNY", items: [item("kept", false, "0.01"), item("late", true, "0.02"), item("silent", true, null)] });
  render(<UsagePanel />);
  const note = await screen.findByText(/dropped when switching relays/);
  expect(note).toHaveTextContent("never came back");
  const cells = (name: string) => within(screen.getByText(name).closest("tr")!);
  expect(cells("late").getByText(charged)).toBeInTheDocument();
  expect(cells("silent").getByText("Unknown cost")).toBeInTheDocument();
  expect(cells("kept").queryByText(charged)).toBeNull();
});

// 操作没做成时必须看得见：以前重新读取会在同一瞬间把报错清掉，按钮灰一下就什么都没了。
const refused = () => new ApiError({ code: "revision_conflict", message: "PRIVATE_SENTINEL", scope: "network", retryable: false, status: 409 });

it("says so when a reconcile fails, and does not wipe the message by reading the list again", async () => {
  mocks.reconcile.mockRejectedValue(refused());
  render(<PendingPanel />);
  fireEvent.click(await screen.findByRole("button", { name: "Reconcile with receipt" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("The saved version changed. Refresh and review it before confirming again.");
  expect(screen.queryByText("PRIVATE_SENTINEL")).toBeNull();
  expect(mocks.pending).toHaveBeenCalledTimes(1);
  // 按钮恢复可用，可以再试；做成了报错就消失，换成结果。
  mocks.reconcile.mockResolvedValue({ state: "settled" });
  fireEvent.click(screen.getByRole("button", { name: "Reconcile with receipt" }));
  await screen.findByText("Reconciled with the saved server receipt.");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(mocks.pending).toHaveBeenCalledTimes(2);
});

it("does not let the list be read again while a reconcile is still running", async () => {
  let finish: (result: { state: string }) => void = () => undefined;
  mocks.reconcile.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  render(<PendingPanel />);
  fireEvent.click(await screen.findByRole("button", { name: "Reconcile with receipt" }));
  expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();
  finish({ state: "settled" });
  await screen.findByText("Reconciled with the saved server receipt.");
  await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled());
});

it.each([
  ["resolve", "Resolve manually", "Resolve pending attempt"],
  ["restore", "Restore", "Restore meter"],
] as const)("keeps the dialog open with the reason inside it when a %s fails", async (kind, button, title) => {
  mocks[kind].mockRejectedValue(refused());
  render(kind === "resolve" ? <PendingPanel /> : <MetersPanel />);
  fireEvent.click(await screen.findByRole("button", { name: button }));
  const dialog = await screen.findByRole("dialog", { name: title });
  fireEvent.change(within(dialog).getByLabelText("Reason (required)"), { target: { value: "已核对" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
  // 弹窗挡着页面，报错要写在弹窗里，而且只写这一处；填好的原因还在，可以直接再试。
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("The saved version changed.");
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(within(dialog).getByLabelText("Reason (required)")).toHaveValue("已核对");
  expect(within(dialog).getByRole("button", { name: "Confirm" })).toBeEnabled();
  // 关掉弹窗，这条报错跟着走，不留到页面上。
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("can read the disabled meters again after the first read failed", async () => {
  mocks.meters.mockRejectedValueOnce(new Error("offline"));
  render(<MetersPanel />);
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect(await screen.findByRole("button", { name: "Restore" })).toBeEnabled();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("keeps the old figures on screen, marked as being read again, while a filter loads", async () => {
  render(<UsagePanel />);
  await screen.findByText("Calls", { selector: "dt" });
  const table = () => screen.getAllByRole("table")[0].parentElement!;
  expect(table()).not.toHaveAttribute("aria-busy");
  let answer: (value: unknown) => void = () => undefined;
  mocks.attempts.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
  fireEvent.change(screen.getByLabelText("Group by"), { target: { value: "model" } });
  await waitFor(() => expect(table()).toHaveAttribute("aria-busy", "true"));
  expect(screen.getByText("Calls", { selector: "dt" })).toBeInTheDocument();
  answer({ total: 0, currency: "CNY", items: [] });
  await waitFor(() => expect(table()).not.toHaveAttribute("aria-busy"));
});
