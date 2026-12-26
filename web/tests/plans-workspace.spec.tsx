import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import PlansWorkspace from "@/features/plans/PlansWorkspace";
import { ApiError } from "@/shared/api/errors";
import { browserStorage } from "@/shared/storage";
import zh from "../locales/zh/app.json";
const pricingRef = { price_version: "price-v1", conversion_version: "conversion-v1", expected_price_revision: 1, expected_conversion_revision: 1, rate_preview_digest: "server-rate-digest" };
const priceDocument = { schema_version: 1, currency: "CNY", unit: "1M_tokens", entries: [{ provider_name: "openai", profile_id: "profile", model_id: "tutor", supplier_model: "exact-model", source_url: "https://example.invalid/prices", checked_at: "2026-10-15T00:00:00Z", effective_from: "2026-10-15T00:00:00Z", effective_until: null, billing_time_basis: "request_start", billing_time_basis_source: "isolated official-contract fixture", pricing: { kind: "flat", categories: { input: { status: "priced", price_cny: "0.123456" }, output: { status: "priced", price_cny: "0.200000" }, cache_read: { status: "priced", price_cny: "0.010001" }, cache_write: { status: "not_applicable", contract_evidence: "fixture contract" }, reasoning: { status: "included", included_in: "output", contract_evidence: "fixture contract" } } } }] };
const priceVersion = { version: "price-v1", revision: 1, status: "ready", document: priceDocument, blockers: [], saved_at: "2026-10-15T00:00:00Z", actor: "fixture-admin", digest: "price-digest" };
const conversionVersion = { version: "conversion-v1", revision: 1, points_per_cny: "7", saved_at: "2026-10-15T00:00:00Z", actor: "fixture-admin" };
const pricingIndex = { price_versions: [priceVersion], conversion_versions: [conversionVersion], current_price_version: "price-v1", latest_price_version: "price-v1", price_revision: 1, current_conversion_version: "conversion-v1", conversion_revision: 1 };
const snapshot = {
  account_id: "student", updated_at: "2026-10-13T00:00:00Z", status: "active" as const,
  period_id: "original-period", entitlement_revision: 7,
  plan: { template_id: "base", version: 1, revision: 1, kind: "plan" as const, name: "Starter", enabled: true, level: 1, total_units: "100000000", weekly_units: "30000000", grant_units: null, duration_days: 30, models: [{ profile_id: "profile", model_id: "tutor", meter_id: "trusted", rates_units: { input: "1000000", output: "2000000" } }], price: null, currency: "CNY" as const, pricing_ref: pricingRef },
  started_at: "2026-10-01T00:00:00Z", expires_at: "2026-10-31T00:00:00Z", next_reset_at: null,
  base: { issued_units: "100000000", consumed_units: "20000000", reserved_units: "10000000", expired_units: "0", available_units: "70000000", pending_units: "10000000" },
  week: { index: 1, started_at: "2026-10-08T00:00:00Z", expires_at: "2026-10-15T00:00:00Z", limit_units: "30000000", consumed_units: "20000000", reserved_units: "10000000", remaining_units: "0", pending_units: "10000000" },
  addons: [{ grant_id: "grant-1", template_id: "addon", version: 1, name: "Standard add-on", granted_at: "2026-10-12T00:00:00Z", expires_at: "2026-10-31T00:00:00Z", issued_units: "5000000", consumed_units: "0", reserved_units: "0", expired_units: "0", available_units: "5000000", pending_units: "0" }],
  totals: { addon_available_units: "5000000", held_units: "10000000", pending_units: "10000000", normal_available_units: "0", admission_available_units: "5000000" },
};
const mocks = vi.hoisted(() => ({ admin: vi.fn(), save: vi.fn(), preview: vi.fn(), action: vi.fn(), query: vi.fn(), push: vi.fn(), pricing: vi.fn(), pricePreview: vi.fn(), priceSave: vi.fn(), conversionSave: vi.fn(), rates: vi.fn(), models: vi.fn(), zh: false }));
const translate = (key: string) => mocks.zh ? (zh as Record<string, string>)[key] ?? key : key;
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: translate, i18n: { language: "en" } }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/lib/auth", () => ({ fetchAuthStatus: vi.fn(async () => ({ authenticated: true, enabled: true, is_admin: true, role: "admin", user_id: "admin" })) }));
vi.mock("@/features/plans/api", async original => ({ ...(await original<typeof import("@/features/plans/api")>()), fetchAdminPlans: mocks.admin, saveTemplate: mocks.save, previewPlanAction: mocks.preview, applyPlanAction: mocks.action, fetchPlanOperation: mocks.query, fetchPricing: mocks.pricing, previewPricing: mocks.pricePreview, savePriceVersion: mocks.priceSave, saveConversionVersion: mocks.conversionSave, previewModelRates: mocks.rates, fetchPricingModels: mocks.models }));
const pricingModels = [
  { profile_id: "profile", model_id: "tutor", model_name: "Tutor", profile_name: "Relay", provider_name: "openai", supplier_model: "exact-model", reason: "" },
  { profile_id: "profile", model_id: "second", model_name: "Second", profile_name: "Relay", provider_name: "openai", supplier_model: "second-model", reason: "" },
];
const higher = { ...snapshot.plan, template_id: "higher", level: 2, total_units: "150000000", weekly_units: "50000000", name: "Higher", version: 3, revision: 3 };
beforeEach(() => {
  mocks.zh = false;
  mocks.pricing.mockResolvedValue(pricingIndex);
  mocks.models.mockResolvedValue({ models: pricingModels });
  mocks.pricePreview.mockResolvedValue({ document: priceDocument, blockers: [], differences: { added: [{ profile_id: "profile", model_id: "tutor" }], changed: [], missing: [], mapping_changed: [] }, preview_digest: "review-digest", binding_proofs: {}, conversion_version: "conversion-v1", points_per_cny: "7" });
  mocks.priceSave.mockResolvedValue({ ...priceVersion, version: "price-v2", revision: 2 });
  mocks.conversionSave.mockResolvedValue({ ...conversionVersion, version: "conversion-v2", revision: 2 });
  mocks.rates.mockResolvedValue({ ...pricingRef, models: snapshot.plan.models, blockers: [] });
  mocks.admin.mockResolvedValue({ templates: [snapshot.plan, higher], accounts: [{ account_id: "student", username: "Learner", snapshot }], models: [{ profile_id: "profile", model_id: "tutor", model: "Tutor", available_meter_ids: ["trusted"] }] });
  mocks.preview.mockResolvedValue({ action: "upgrade", account_id: "student", template: higher, snapshot, period_id: snapshot.period_id, entitlement_revision: 7, delta_units: "50000000", new_week_remaining_units: "20000000", started_at: snapshot.started_at, expires_at: snapshot.expires_at });
  mocks.action.mockResolvedValue({ operation_id: "fixture" });
});
it("upgrades only a saved higher-level version with server delta and CAS", async () => {
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Higher · v3/ });
  fireEvent.change(screen.getByLabelText("Student"), { target: { value: "student" } });
  fireEvent.change(screen.getByLabelText("Operation"), { target: { value: "upgrade" } });
  fireEvent.change(screen.getByLabelText("Saved enabled version"), { target: { value: "higher:3" } });
  fireEvent.change(screen.getByLabelText("Actual purchase or approval source"), { target: { value: "Offline approval fixture" } });
  fireEvent.click(screen.getByRole("button", { name: "Review server preview" }));
  const dialog = await screen.findByRole("dialog", { name: "Confirm plan upgrade" });
  expect(within(dialog).getByText("Points issued by this operation: 50")).toBeInTheDocument();
  expect(within(dialog).getByText("Plan total: 100")).toBeInTheDocument();
  expect(within(dialog).getByText(/New weekly remaining: 20/)).toBeInTheDocument();
  expect(within(dialog).getByText(/UTC 2026-10-31/)).toBeInTheDocument();
  expect(within(dialog).getByText(/existing attempts retain their snapshot/)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(mocks.action).toHaveBeenCalledTimes(1));
  expect(mocks.action.mock.calls[0][0]).toMatchObject({ action: "upgrade", period_id: "original-period", expected_revision: 7, template_id: "higher", version: 3, source_note: "Offline approval fixture" });
  expect(mocks.action.mock.calls[0][0].operation_id).toEqual(expect.any(String));
});

it("says inside the confirm dialog why an activation did not go through or is not known yet", async () => {
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Higher · v3/ });
  fireEvent.change(screen.getByLabelText("Student"), { target: { value: "student" } });
  fireEvent.change(screen.getByLabelText("Operation"), { target: { value: "upgrade" } });
  fireEvent.change(screen.getByLabelText("Saved enabled version"), { target: { value: "higher:3" } });
  fireEvent.change(screen.getByLabelText("Actual purchase or approval source"), { target: { value: "Offline source" } });
  fireEvent.click(screen.getByRole("button", { name: "Review server preview" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).queryByRole("alert")).toBeNull();

  mocks.action.mockRejectedValueOnce(new ApiError({ code: "revision_conflict", message: "changed elsewhere", scope: "network", retryable: false, status: 409 }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
  expect(await within(dialog).findByRole("alert")).not.toBeEmptyDOMElement();
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "Confirm" })).toBeEnabled());

  mocks.action.mockRejectedValueOnce(new TypeError("lost action response"));
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
  expect(await within(dialog).findByText("The result is still being confirmed. Query the original operation.")).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "Confirm" })).toBeDisabled();
});

it("unknown activation releases the preview dialog while retaining the original query and blocking new submissions", async () => {
  mocks.action.mockRejectedValueOnce(new TypeError("lost action response"));
  mocks.query.mockResolvedValue({ status: "unknown", result: null });
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Higher · v3/ });
  fireEvent.change(screen.getByLabelText("Student"), { target: { value: "student" } });
  fireEvent.change(screen.getByLabelText("Operation"), { target: { value: "upgrade" } });
  fireEvent.change(screen.getByLabelText("Saved enabled version"), { target: { value: "higher:3" } });
  fireEvent.change(screen.getByLabelText("Actual purchase or approval source"), { target: { value: "Offline source" } });
  fireEvent.click(screen.getByRole("button", { name: "Review server preview" }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Confirm" }));
  await screen.findByText("Confirming upgrade result…");
  const original = mocks.action.mock.calls[0][0];
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Return to review" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: "Review server preview" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Confirm original result" }));
  await waitFor(() => expect(mocks.query).toHaveBeenCalledWith(original.operation_id));
  expect(mocks.action).toHaveBeenCalledTimes(1);
});
it("unknown save retains the draft, queries the original ID, and resends the same payload", async () => {
  mocks.save.mockRejectedValue(new TypeError("lost response"));
  mocks.query.mockImplementation(async id => ({ operation_id: id, status: "unknown", result: null }));
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Higher · v3/ });
  fireEvent.click(screen.getByRole("button", { name: /Starter · v1/ }));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Revised template" } });
  fireEvent.submit(screen.getByLabelText("Name").closest("form")!);
  await screen.findByText("Confirming save result…");
  const original = mocks.save.mock.calls[0][0];
  expect(original.models[0]).not.toHaveProperty("rates_units");
  fireEvent.click(screen.getByRole("button", { name: "Confirm original result" }));
  await waitFor(() => expect(mocks.query).toHaveBeenCalledWith(original.operation_id));
  fireEvent.click(screen.getByRole("button", { name: "Resend the same operation" }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
  expect(mocks.save.mock.calls[1][0]).toEqual(original);
  expect(screen.getByLabelText("Name")).toHaveValue("Revised template");
  expect(screen.queryByText("Plan template saved")).not.toBeInTheDocument();
});
it("known revision refusal retains typed fields and unlocks them without a success message", async () => {
  mocks.save.mockRejectedValue(new ApiError({ code: "revision_conflict", message: "stale fixture", scope: "network", retryable: false, status: 409 }));
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Higher · v3/ });
  fireEvent.click(screen.getByRole("button", { name: /Starter · v1/ }));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Keep my draft" } });
  fireEvent.submit(screen.getByLabelText("Name").closest("form")!);
  await screen.findByText(/Changes did not take effect./);
  expect(screen.getByLabelText("Name")).toHaveValue("Keep my draft");
  expect(screen.getByLabelText("Name")).toBeEnabled();
});
it("dirty switching uses the shared dialog with Keep editing and Discard", async () => {
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Higher · v3/ });
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Unsaved" } });
  fireEvent.click(screen.getByRole("button", { name: "New add-on template" }));
  const dialog = screen.getByRole("alertdialog", { name: "Unsaved changes" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Keep editing" }));
  expect(screen.getByLabelText("Name")).toHaveValue("Unsaved");
  fireEvent.click(screen.getByRole("button", { name: "New add-on template" }));
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Discard" }));
  expect(screen.getByLabelText("Fixed add-on points")).toBeInTheDocument();
  expect(screen.queryByLabelText("Plan level")).not.toBeInTheDocument();
});

async function beginUnknownAddon() {
  const addon = { ...snapshot.plan, kind: "addon", template_id: "addon", name: "Fixed add-on", level: null, total_units: null, weekly_units: null, grant_units: "5000000", models: [] };
  mocks.admin.mockResolvedValue({ templates: [snapshot.plan, higher, addon], accounts: [{ account_id: "student", username: "Learner", snapshot }], models: [] });
  mocks.preview.mockResolvedValue({ action: "addon", account_id: "student", template: addon, snapshot, period_id: snapshot.period_id, entitlement_revision: 7, delta_units: null, new_week_remaining_units: null, started_at: snapshot.started_at, expires_at: snapshot.expires_at });
  mocks.action.mockRejectedValueOnce(new TypeError("committed but response lost"));
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Higher · v3/ });
  fireEvent.change(screen.getByLabelText("Student"), { target: { value: "student" } });
  fireEvent.change(screen.getByLabelText("Operation"), { target: { value: "addon" } });
  fireEvent.change(screen.getByLabelText("Saved enabled version"), { target: { value: "addon:1" } });
  fireEvent.change(screen.getByLabelText("Actual purchase or approval source"), { target: { value: "Approved original receipt" } });
  fireEvent.click(screen.getByRole("button", { name: "Review server preview" }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Confirm" }));
  await screen.findByText("Confirming add-on result…");
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Return to review" }));
  expect(screen.getByRole("button", { name: "Resend the same operation" })).toBeDisabled();
  mocks.query.mockImplementation(async id => ({ operation_id: id, status: "unknown", result: null }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm original result" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Resend the same operation" })).toBeEnabled());
  mocks.query.mockClear();
  return { original: mocks.action.mock.calls[0][0], stored: sessionStorage.getItem("dt:plans:pending:admin") };
}

function expectEconomicActionsBlocked() {
  expect(screen.getByRole("button", { name: "Save template" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "New plan template" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "New add-on template" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Review server preview" })).toBeDisabled();
  expect(screen.getByLabelText("Operation")).toBeDisabled();
}

it.each([401, 403, 429])("retains an unknown add-on and its original snapshot when resending returns %s", async status => {
  const { original, stored } = await beginUnknownAddon();
  mocks.action.mockRejectedValueOnce(new ApiError({ code: "retry_refused", message: `recovery refused ${status}`, scope: "network", retryable: false, status }));
  mocks.query.mockResolvedValue({ operation_id: original.operation_id, status: "unknown", result: null });
  fireEvent.click(screen.getByRole("button", { name: "Resend the same operation" }));
  await screen.findByText("Unable to confirm operation");
  expect(screen.queryByText(`recovery refused ${status}`)).toBeNull();
  expect(mocks.action.mock.calls[1][0]).toEqual(original);
  expect(sessionStorage.getItem("dt:plans:pending:admin")).toBe(stored);
  expectEconomicActionsBlocked();
  fireEvent.click(screen.getByRole("button", { name: "Confirm original result" }));
  await waitFor(() => expect(mocks.query).toHaveBeenCalledWith(original.operation_id));
  expect(mocks.action).toHaveBeenCalledTimes(2);
  expectEconomicActionsBlocked();
});

it("does not rewrite an unknown operation when browser persistence becomes unavailable, and only its matching result unlocks it", async () => {
  const { original, stored } = await beginUnknownAddon();
  const write = vi.spyOn(browserStorage, "writeRaw").mockReturnValue(false);
  mocks.action.mockRejectedValueOnce(new TypeError("recovery transport failed"));
  fireEvent.click(screen.getByRole("button", { name: "Resend the same operation" }));
  await screen.findByText("Unable to confirm operation");
  expect(screen.queryByText("recovery transport failed")).toBeNull();
  expect(write).not.toHaveBeenCalled();
  expect(mocks.action.mock.calls[1][0]).toEqual(original);
  expect(sessionStorage.getItem("dt:plans:pending:admin")).toBe(stored);
  expectEconomicActionsBlocked();
  mocks.query.mockResolvedValueOnce({ operation_id: "another-operation", status: "complete", result: { operation_id: "another-operation" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm original result" }));
  await waitFor(() => expect(mocks.query).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByRole("button", { name: "Confirm original result" })).not.toBeDisabled());
  expect(sessionStorage.getItem("dt:plans:pending:admin")).toBe(stored);
  expectEconomicActionsBlocked();
  mocks.query.mockResolvedValueOnce({ operation_id: original.operation_id, status: "complete", result: { operation_id: original.operation_id } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm original result" }));
  await screen.findByText("Add-on activated");
  expect(sessionStorage.getItem("dt:plans:pending:admin")).toBeNull();
  expect(screen.queryByRole("button", { name: "Confirm original result" })).toBeNull();
  expect(mocks.action).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(screen.getByLabelText("Operation")).toBeEnabled());
});

it.each(["", "0", "0.00", "12.30", "9007199254740993123456.78"])("saves an optional CNY price without changing its decimal text: %s", async price => {
  mocks.save.mockResolvedValue({ ...snapshot.plan, price: price || null });
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Starter · v1/ });
  fireEvent.click(screen.getByRole("button", { name: /Starter · v1/ }));
  const input = screen.getByLabelText("Price (CNY yuan, optional)");
  expect(input).toHaveValue("");
  expect(screen.getByText("Offline price not set")).toBeInTheDocument();
  expect(screen.queryByLabelText(/Currency/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "CNY template" } });
  if (price) fireEvent.change(input, { target: { value: price } });
  expect(input).toBeValid();
  fireEvent.submit(input.closest("form")!);
  await screen.findByText("Plan template saved");
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(mocks.save.mock.calls[0][0]).toMatchObject({ price: price || null, currency: "CNY", template_id: "base", expected_revision: 1 });
  expect(input).toHaveValue(price);
  expect(screen.queryByText("Offline price not set") !== null).toBe(price === "");
});

it.each(["-1", "1.234", "1e3", "NaN", "Infinity", "+1", ".50", "1.", "1,00", " 1.00 "])("rejects an invalid price before sending or persisting an operation: %s", async price => {
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Starter · v1/ });
  const input = screen.getByLabelText("Price (CNY yuan, optional)");
  fireEvent.change(input, { target: { value: price } });
  expect(input).toBeInvalid();
  fireEvent.submit(input.closest("form")!);
  await screen.findByText("Enter a non-negative CNY price with at most two decimal places.");
  expect(mocks.save).not.toHaveBeenCalled();
  expect(sessionStorage.getItem("dt:plans:pending:admin")).toBeNull();
  expect(input).toHaveValue(price);
  expect(input).toBeEnabled();
});

it.each(["revision_conflict", "unrecognized_provider_error", "constructor"])("shows safe Chinese feedback and retains the draft for %s", async code => {
  mocks.zh = true;
  mocks.save.mockRejectedValueOnce(new ApiError({ code, message: "PRIVATE_PROVIDER_ERROR_KEY_SENTINEL", scope: "network", retryable: false, status: 409 }));
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Starter · v1/ });
  fireEvent.click(screen.getByRole("button", { name: /Starter · v1/ }));
  fireEvent.change(screen.getByLabelText(zh.Name), { target: { value: "保留草稿" } });
  fireEvent.submit(screen.getByLabelText(zh.Name).closest("form")!);
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("修改未生效。");
  expect(alert).toHaveTextContent(code === "revision_conflict" ? "已保存版本已变更，请刷新并核对后再确认。" : "套餐操作暂时无法完成，请重试。");
  expect(alert).not.toHaveTextContent("PRIVATE_PROVIDER_ERROR_KEY_SENTINEL");
  expect(screen.getByLabelText(zh.Name)).toHaveValue("保留草稿");
  expect(screen.getByLabelText(zh.Name)).toBeEnabled();
});

async function openPricingForm() {
  const mounted = render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Starter · v1/ });
  fireEvent.click(screen.getByRole("button", { name: /Starter · v1/ }));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Preserved plan draft" } });
  fireEvent.click(screen.getByRole("button", { name: "Set CNY cost prices" }));
  await screen.findByRole("region", { name: "CNY cost prices" });
  return mounted;
}
// 其余用例走手写 JSON 这条路；价格表单自己的用例在文件末尾。
async function openPricing() {
  const mounted = await openPricingForm();
  fireEvent.click(screen.getByRole("button", { name: "JSON (advanced)" }));
  await screen.findByLabelText("JSON price document");
  return mounted;
}

async function reviewPrice() {
  fireEvent.change(screen.getByLabelText("JSON price document"), { target: { value: JSON.stringify(priceDocument) } });
  fireEvent.click(screen.getByRole("button", { name: "Validate and review price differences" }));
  await screen.findByRole("button", { name: "Save price version" });
}

it("reviews JSON, sources and differences in the same full-width workspace; a price save preserves the plan draft", async () => {
  await openPricing();
  await reviewPrice();
  expect(mocks.pricePreview).toHaveBeenCalledWith({ base_price_version: "price-v1", expected_revision: 1, document: JSON.stringify(priceDocument) });
  expect(screen.getByText("Price document ready for review").closest("[role=status]")).not.toBeNull();
  expect(screen.getByLabelText("Price sources")).toHaveTextContent("https://example.invalid/prices");
  expect(screen.getByText("Price difference: added").parentElement).toHaveTextContent("profile / tutor");
  expect(screen.getByText(/unit 1M_tokens; flat/)).toHaveTextContent("0.123456 CNY");
  fireEvent.click(screen.getByRole("button", { name: "Save price version" }));
  const dialog = screen.getByRole("dialog", { name: "Confirm ready price version" });
  expect(dialog).toHaveTextContent("This saves one immutable version.");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByLabelText("JSON price document")).toHaveValue(JSON.stringify(priceDocument));
  fireEvent.click(screen.getByRole("button", { name: "Save price version" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }));
  await screen.findByText("Price version saved · price-v2");
  expect(mocks.priceSave.mock.calls[0][0]).toMatchObject({ base_price_version: "price-v1", expected_revision: 1, preview_digest: "review-digest", save_as: "ready" });
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.conversionSave).not.toHaveBeenCalled();
  expect(screen.queryByText("Plan template saved")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Return to plan draft" }));
  fireEvent.click(within(screen.getByRole("alertdialog", { name: "Unsaved changes" })).getByRole("button", { name: "Discard" }));
  expect(screen.getByLabelText("Name")).toHaveValue("Preserved plan draft");
});

it("imports a JSON file without contacting a supplier and invalid JSON remains editable", async () => {
  await openPricing();
  const file = new File([JSON.stringify(priceDocument)], "prices.json", { type: "application/json" });
  Object.defineProperty(file, "text", { value: async () => JSON.stringify(priceDocument) });
  fireEvent.change(screen.getByLabelText("JSON price file"), { target: { files: [file] } });
  await waitFor(() => expect(screen.getByLabelText("JSON price document")).toHaveValue(JSON.stringify(priceDocument)));
  fireEvent.change(screen.getByLabelText("JSON price document"), { target: { value: "invalid JSON" } });
  fireEvent.click(screen.getByRole("button", { name: "Validate and review price differences" }));
  await screen.findByText("Enter a valid JSON price document.");
  expect(mocks.pricePreview).not.toHaveBeenCalled();
  expect(screen.getByLabelText("JSON price document")).toBeEnabled();
});

it("keeps unknown categories as visible draft blockers, never saving ready silently", async () => {
  mocks.pricePreview.mockResolvedValueOnce({ document: priceDocument, blockers: [{ path: "entries[0].pricing.categories.cache_write", reason: "计费条件未知" }], differences: { added: [], changed: [], missing: [{ profile_id: "missing-profile", model_id: "missing-model" }], mapping_changed: [{ profile_id: "mapped-profile", model_id: "mapped-model" }] }, preview_digest: "draft-review", binding_proofs: {}, conversion_version: null, points_per_cny: null });
  await openPricing(); await reviewPrice();
  expect(screen.getByLabelText("Price blockers")).toHaveTextContent("计费条件未知");
  expect(screen.getByRole("button", { name: "Save price version" })).toBeDisabled();
  expect(screen.getByText("Price difference: missing").parentElement).toHaveTextContent("missing-profile / missing-model");
  fireEvent.click(screen.getByRole("button", { name: "Save draft version" }));
  fireEvent.click(within(screen.getByRole("dialog", { name: "Confirm draft price version" })).getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(mocks.priceSave).toHaveBeenCalledTimes(1));
  expect(mocks.priceSave.mock.calls[0][0]).toMatchObject({ save_as: "draft", preview_digest: "draft-review" });
  expect(mocks.save).not.toHaveBeenCalled();
});

it.each(["999999999999999999", "0007"])("has no implicit N and saves its exact integer text independently: %s", async points => {
  mocks.pricing.mockResolvedValue({ ...pricingIndex, conversion_versions: [], current_conversion_version: null, conversion_revision: 0 });
  await openPricing();
  const input = screen.getByLabelText("Points per CNY yuan (N)");
  expect(input).toHaveValue("");
  expect(within(screen.getByRole("region", { name: "Conversion rules" })).getByText("No conversion rule is set. Prices can be saved; plan rates cannot be generated.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save conversion rule version" })).toBeDisabled();
  fireEvent.change(input, { target: { value: points } });
  fireEvent.click(screen.getByRole("button", { name: "Save conversion rule version" }));
  fireEvent.click(within(screen.getByRole("dialog", { name: "Confirm conversion rule version" })).getByRole("button", { name: "Confirm" }));
  await screen.findByText("Conversion rule version saved · conversion-v2");
  expect(mocks.conversionSave.mock.calls[0][0]).toMatchObject({ base_conversion_version: null, expected_revision: 0, points_per_cny: points });
  expect(mocks.priceSave).not.toHaveBeenCalled(); expect(mocks.save).not.toHaveBeenCalled();
});

it.each(["0", "1.5", "1e3", "+1", " 7 ", "1234567890123456789"])("refuses invalid N without sending: %s", async value => {
  await openPricing();
  fireEvent.change(screen.getByLabelText("Points per CNY yuan (N)"), { target: { value } });
  expect(screen.getByRole("button", { name: "Save conversion rule version" })).toBeDisabled();
  expect(mocks.conversionSave).not.toHaveBeenCalled();
});

it.each(["price", "conversion"] as const)("retains the %s operation snapshot through unknown queries, permission refusal and refresh", async kind => {
  const save = kind === "price" ? mocks.priceSave : mocks.conversionSave;
  save.mockRejectedValueOnce(new TypeError("lost response"));
  const mounted = await openPricing();
  if (kind === "price") { await reviewPrice(); fireEvent.click(screen.getByRole("button", { name: "Save price version" })); }
  else { fireEvent.change(screen.getByLabelText("Points per CNY yuan (N)"), { target: { value: "9007199254740993" } }); fireEvent.click(screen.getByRole("button", { name: "Save conversion rule version" })); }
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }));
  await screen.findByText(kind === "price" ? "Confirming price version result…" : "Confirming conversion rule result…");
  expect(screen.getByRole("button", { name: "Return to plan draft" })).toBeDisabled();
  expect(screen.getByText("The result is still being confirmed. Query the original operation.").closest("[role=status]")).not.toBeNull();
  const original = save.mock.calls[0][0];
  const stored = sessionStorage.getItem(`dt:plans:pending:admin:${kind}`);
  expect(stored).toContain(original.operation_id);
  expect(screen.getByRole("button", { name: "Resend the same operation" })).toBeDisabled();
  mocks.query.mockResolvedValueOnce({ operation_id: "wrong-id", status: "complete", result: priceVersion });
  fireEvent.click(screen.getByRole("button", { name: "Confirm original result" }));
  await waitFor(() => expect(mocks.query).toHaveBeenCalledTimes(1));
  expect(sessionStorage.getItem(`dt:plans:pending:admin:${kind}`)).toBe(stored);
  mocks.query.mockResolvedValueOnce({ operation_id: original.operation_id, status: "unknown", result: null });
  fireEvent.click(screen.getByRole("button", { name: "Confirm original result" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Resend the same operation" })).toBeEnabled());
  save.mockRejectedValueOnce(new ApiError({ code: "admin_required", message: "PRIVATE_CREDENTIAL_SENTINEL", scope: "network", retryable: false, status: 403 }));
  fireEvent.click(screen.getByRole("button", { name: "Resend the same operation" }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(save.mock.calls[1][0]).toEqual(original);
  expect(sessionStorage.getItem(`dt:plans:pending:admin:${kind}`)).toBe(stored);
  expect(screen.queryByText("PRIVATE_CREDENTIAL_SENTINEL")).toBeNull();
  mounted.unmount();
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: "Set CNY cost prices" });
  fireEvent.click(screen.getByRole("button", { name: "Set CNY cost prices" }));
  expect(screen.getByRole("button", { name: "Resend the same operation" })).toBeDisabled();
  mocks.query.mockResolvedValueOnce({ operation_id: original.operation_id, status: "complete", result: kind === "price" ? priceVersion : conversionVersion });
  fireEvent.click(screen.getByRole("button", { name: "Confirm original result" }));
  await screen.findByText(kind === "price" ? "Price version saved · price-v1" : "Conversion rule version saved · conversion-v1");
  expect(sessionStorage.getItem(`dt:plans:pending:admin:${kind}`)).toBeNull();
  expect(save).toHaveBeenCalledTimes(2);
});

const staleHint = "Select current saved price and conversion versions, then review server-generated rates.";

it("refuses stale price previews while keeping JSON and the original template choices", async () => {
  await openPricing(); await reviewPrice();
  mocks.pricing.mockResolvedValue({ ...pricingIndex, latest_price_version: "draft-v2", price_revision: 2 });
  fireEvent.click(screen.getByRole("button", { name: "Refresh pricing versions" }));
  await screen.findByText("Pricing versions changed. Refresh and preview again before saving.");
  expect(screen.getByRole("button", { name: "Save price version" })).toBeDisabled();
  expect(screen.getByLabelText("JSON price document")).toHaveValue(JSON.stringify(priceDocument));
  fireEvent.click(screen.getByRole("button", { name: "Return to plan draft" }));
  fireEvent.click(within(screen.getByRole("alertdialog", { name: "Unsaved changes" })).getByRole("button", { name: "Discard" }));
  expect(screen.getByLabelText("Name")).toHaveValue("Preserved plan draft");
  expect(screen.getByLabelText("Saved price version")).toHaveValue("price-v1");
  // 新存的只是草稿，当前就绪版本没变：已审过的费率仍然有效，不会被它挤掉。
  expect(screen.queryByText(staleHint)).toBeNull();
});

it("keeps the reviewed rates valid when only a draft price was saved", async () => {
  mocks.save.mockResolvedValue({ ...snapshot.plan });
  await openPricing();
  mocks.pricing.mockResolvedValue({ ...pricingIndex, latest_price_version: "draft-v2", price_revision: 2 });
  fireEvent.click(screen.getByRole("button", { name: "Refresh pricing versions" }));
  await waitFor(() => expect(mocks.pricing).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button", { name: "Return to plan draft" }));
  fireEvent.click(within(screen.getByRole("alertdialog", { name: "Unsaved changes" })).getByRole("button", { name: "Discard" }));
  expect(screen.queryByText(staleHint)).toBeNull();
  fireEvent.submit(screen.getByLabelText("Name").closest("form")!);
  await screen.findByText("Plan template saved");
  expect(mocks.save).toHaveBeenCalledTimes(1);
});

it("asks for a new rate review once the ready price version is no longer the one the template used", async () => {
  mocks.pricing.mockResolvedValue({ ...pricingIndex, current_price_version: "price-v3", latest_price_version: "price-v3", price_revision: 3 });
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Starter · v1/ });
  fireEvent.click(screen.getByRole("button", { name: /Starter · v1/ }));
  await screen.findByText(staleHint);
  fireEvent.submit(screen.getByLabelText("Name").closest("form")!);
  expect(mocks.save).not.toHaveBeenCalled();
});

it("keeps price and N unknown receipts independent when both responses are lost", async () => {
  mocks.priceSave.mockRejectedValueOnce(new TypeError("lost price response"));
  mocks.conversionSave.mockRejectedValueOnce(new TypeError("lost conversion response"));
  await openPricing(); await reviewPrice();
  fireEvent.click(screen.getByRole("button", { name: "Save price version" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }));
  await screen.findByText("Confirming price version result…");
  fireEvent.change(screen.getByLabelText("Points per CNY yuan (N)"), { target: { value: "17" } });
  fireEvent.click(screen.getByRole("button", { name: "Save conversion rule version" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }));
  await screen.findByText("Confirming conversion rule result…");
  const priceId = mocks.priceSave.mock.calls[0][0].operation_id;
  const conversionId = mocks.conversionSave.mock.calls[0][0].operation_id;
  expect(priceId).not.toEqual(conversionId);
  const conversionReceipt = sessionStorage.getItem("dt:plans:pending:admin:conversion");
  mocks.query.mockResolvedValueOnce({ operation_id: priceId, status: "complete", result: priceVersion });
  fireEvent.click(within(screen.getByRole("region", { name: "Price versions" })).getByRole("button", { name: "Confirm original result" }));
  await screen.findByText("Price version saved · price-v1");
  expect(sessionStorage.getItem("dt:plans:pending:admin:price")).toBeNull();
  expect(sessionStorage.getItem("dt:plans:pending:admin:conversion")).toBe(conversionReceipt);
  expect(within(screen.getByRole("region", { name: "Conversion rules" })).getByRole("button", { name: "Confirm original result" })).toBeEnabled();
  expect(mocks.save).not.toHaveBeenCalled();
});

it("retains JSON on an explicit pricing CAS refusal with safe Chinese feedback", async () => {
  mocks.priceSave.mockRejectedValueOnce(new ApiError({ code: "pricing_conflict", message: "PRIVATE_BINDING_CONFIG_SENTINEL", scope: "network", retryable: false, status: 409 }));
  await openPricing(); await reviewPrice();
  mocks.zh = true;
  fireEvent.click(screen.getByRole("button", { name: "Save price version" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: zh.Confirm }));
  await screen.findByText(/价格或换算规则版本已变更，请刷新并重新预览后保存。/);
  expect(screen.getByLabelText(zh["JSON price document"])).toHaveValue(JSON.stringify(priceDocument));
  expect(screen.queryByText("PRIVATE_BINDING_CONFIG_SENTINEL")).toBeNull();
  expect(sessionStorage.getItem("dt:plans:pending:admin:price")).toBeNull();
});

it("disables both pricing confirmation actions while the save is in flight", async () => {
  let resolveSave: ((value: typeof priceVersion) => void) | undefined;
  mocks.priceSave.mockImplementationOnce(() => new Promise<typeof priceVersion>(resolve => { resolveSave = resolve; }));
  await openPricing(); await reviewPrice();
  fireEvent.click(screen.getByRole("button", { name: "Save price version" }));
  const dialog = screen.getByRole("dialog", { name: "Confirm ready price version" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
  await waitFor(() => {
    expect(within(dialog).getByRole("button", { name: "Return to review" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Confirm" })).toBeDisabled();
  });
  resolveSave?.({ ...priceVersion, version: "price-v2", revision: 2 });
  await screen.findByText("Price version saved · price-v2");
});

it("shows server-derived rates exactly and submits model identities plus pricing_ref only", async () => {
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Starter · v1/ });
  fireEvent.click(screen.getByRole("button", { name: /Starter · v1/ }));
  expect(screen.queryByLabelText("Meter")).toBeNull();
  expect(screen.queryByLabelText("Rate: input")).toBeNull();
  mocks.rates.mockResolvedValueOnce({ ...pricingRef, rate_preview_digest: "reviewed-exact-rates", models: [{ profile_id: "profile", model_id: "tutor", meter_id: "trusted", rates_units: { input: "9007199254740993123456", output: "1" } }], blockers: [] });
  fireEvent.click(screen.getByRole("button", { name: "Review server-generated rates" }));
  await screen.findByText(/9,007,199,254,740,993.123456/);
  mocks.save.mockResolvedValueOnce(snapshot.plan);
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Derived-rate template" } });
  fireEvent.submit(screen.getByLabelText("Name").closest("form")!);
  await screen.findByText("Plan template saved");
  const body = mocks.save.mock.calls[0][0];
  expect(body.models).toEqual([{ profile_id: "profile", model_id: "tutor" }]);
  expect(body.pricing_ref).toEqual({ ...pricingRef, rate_preview_digest: "reviewed-exact-rates" });
  expect(JSON.stringify(body.models)).not.toMatch(/meter_id|rates/);
});

it("keeps all-zero or unknown generated rates blocked without minimum-price or hand-edit fallbacks", async () => {
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Starter · v1/ });
  fireEvent.click(screen.getByRole("button", { name: /Starter · v1/ }));
  mocks.rates.mockResolvedValueOnce({ ...pricingRef, rate_preview_digest: "", models: [], blockers: [{ path: "models[0]", reason: "全零价格不能用于当前收费模型" }] });
  fireEvent.click(screen.getByRole("button", { name: "Review server-generated rates" }));
  await screen.findByText(/全零价格不能用于当前收费模型/);
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Blocked template" } });
  fireEvent.submit(screen.getByLabelText("Name").closest("form")!);
  expect(mocks.save).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("Rate: input")).toBeNull();
});

it.each(["price", "conversion"])("locks economic writes when the %s pending receipt cannot be restored", async kind => {
  const damaged = "{damaged original receipt";
  sessionStorage.setItem(`dt:plans:pending:admin:${kind}`, damaged);
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: "Set CNY cost prices" });
  fireEvent.click(screen.getByRole("button", { name: "Set CNY cost prices" }));
  await screen.findByText("The pending operation could not be restored. Check the original operation before trying again.");
  await screen.findByRole("region", { name: "Second" });
  expect(within(screen.getByRole("region", { name: "Second" })).getByRole("button", { name: "Set a price" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Validate and review price differences" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "JSON (advanced)" })).toBeDisabled();
  expect(screen.getByLabelText("Points per CNY yuan (N)")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Save conversion rule version" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Return to plan draft" }));
  fireEvent.click(within(screen.getByRole("alertdialog", { name: "Unsaved changes" })).getByRole("button", { name: "Discard" }));
  expect(screen.getByRole("button", { name: "Save template" })).toBeDisabled();
  expect(sessionStorage.getItem(`dt:plans:pending:admin:${kind}`)).toBe(damaged);
  expect(mocks.priceSave).not.toHaveBeenCalled(); expect(mocks.conversionSave).not.toHaveBeenCalled(); expect(mocks.save).not.toHaveBeenCalled();
});

it("locks the original template writes without deleting an unreadable receipt", async () => {
  const damaged = "{damaged template receipt";
  sessionStorage.setItem("dt:plans:pending:admin", damaged);
  render(<PlansWorkspace />);
  await screen.findByText("The pending operation could not be restored. Check the original operation before trying again.");
  expect(screen.getByRole("button", { name: "Save template" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Set CNY cost prices" })).toBeDisabled();
  fireEvent.submit(screen.getByLabelText("Name").closest("form")!);
  expect(mocks.save).not.toHaveBeenCalled();
  expect(sessionStorage.getItem("dt:plans:pending:admin")).toBe(damaged);
});

it("exposes the complete normalized and saved JSON for category, price and time-band review", async () => {
  await openPricing(); await reviewPrice();
  const normalized = screen.getByText("Normalized price document").parentElement!;
  expect(normalized.querySelector("pre")).toHaveTextContent('"price_cny": "0.123456"');
  expect(normalized.querySelector("pre")).toHaveTextContent('"included_in": "output"');
  expect(normalized.querySelector("pre")).toHaveTextContent('"billing_time_basis": "request_start"');
  const saved = screen.getByText("Saved price document").parentElement!;
  expect(saved.querySelector("pre")).toHaveTextContent('"source_url": "https://example.invalid/prices"');
  expect(saved.querySelector("pre")).toHaveClass("whitespace-pre-wrap");
});


it("opens with the student named in the link already chosen", async () => {
  window.history.pushState({}, "", "/admin/plans?account=student");
  try {
    render(<PlansWorkspace />);
    await screen.findByRole("button", { name: /Higher · v3/ });
    await waitFor(() => expect((screen.getByLabelText("Student") as HTMLSelectElement).value).toBe("student"));
  } finally {
    window.history.pushState({}, "", "/");
  }
});

it("ignores a linked student who is not on the list", async () => {
  window.history.pushState({}, "", "/admin/plans?account=someone-else");
  try {
    render(<PlansWorkspace />);
    await screen.findByRole("button", { name: /Higher · v3/ });
    expect((screen.getByLabelText("Student") as HTMLSelectElement).value).toBe("");
  } finally {
    window.history.pushState({}, "", "/");
  }
});

// 从用户页「开通套餐」过来：选好学生之后直接滚到「学生套餐操作」，手机上不用在模板表单里往下翻。
function watchScrolling() {
  const scrolled: Element[] = [];
  Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value(this: Element) { scrolled.push(this); } });
  return { scrolled, stop: () => { Reflect.deleteProperty(Element.prototype, "scrollIntoView"); window.history.pushState({}, "", "/"); } };
}

it("scrolls the linked student's plan operations into view once the list has loaded", async () => {
  const watch = watchScrolling();
  window.history.pushState({}, "", "/admin/plans?account=student");
  try {
    render(<PlansWorkspace />);
    await screen.findByRole("button", { name: /Higher · v3/ });
    await waitFor(() => expect(watch.scrolled).toHaveLength(1));
    expect(within(watch.scrolled[0] as HTMLElement).getByRole("heading", { name: "Student plan operations" })).toBeInTheDocument();
  } finally { watch.stop(); }
});

it("brings an error at the top of the page into view for someone working further down", async () => {
  const watch = watchScrolling();
  mocks.preview.mockRejectedValue(new ApiError({ code: "revision_conflict", message: "stale fixture", scope: "network", retryable: false, status: 409 }));
  try {
    render(<PlansWorkspace />);
    await screen.findByRole("button", { name: /Higher · v3/ });
    fireEvent.change(screen.getByLabelText("Student"), { target: { value: "student" } });
    fireEvent.change(screen.getByLabelText("Saved enabled version"), { target: { value: "higher:3" } });
    fireEvent.change(screen.getByLabelText("Actual purchase or approval source"), { target: { value: "Offline source" } });
    fireEvent.click(screen.getByRole("button", { name: "Review server preview" }));
    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(watch.scrolled.some(element => element.contains(alert))).toBe(true));
  } finally { watch.stop(); }
});

it("stays where it is when the link names nobody on the list, or there is no link", async () => {
  const watch = watchScrolling();
  try {
    window.history.pushState({}, "", "/admin/plans?account=someone-else");
    const { unmount } = render(<PlansWorkspace />);
    await screen.findByRole("button", { name: /Higher · v3/ });
    unmount();
    window.history.pushState({}, "", "/admin/plans");
    render(<PlansWorkspace />);
    await screen.findByRole("button", { name: /Higher · v3/ });
    expect(watch.scrolled).toEqual([]);
  } finally { watch.stop(); }
});

// 存模板时「结果还在确认」只该在结果真的不明时出现；快照照旧在发送之前就存好，按钮照旧全停用。
const RECOVERY = "The result is still being confirmed. Query the original operation.";
async function editTemplate() {
  await screen.findByRole("button", { name: /Starter · v1/ });
  fireEvent.click(screen.getByRole("button", { name: /Starter · v1/ }));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Revised template" } });
}
const submitTemplate = () => fireEvent.submit(screen.getByLabelText("Name").closest("form")!);

it("keeps the recovery panel off the page while a first save is on its way, with everything locked and the snapshot stored", async () => {
  const watch = watchScrolling();
  let answer: (value: unknown) => void = () => undefined;
  let storedWhenSent: string | null = null;
  mocks.save.mockImplementationOnce(() => {
    storedWhenSent = sessionStorage.getItem("dt:plans:pending:admin");
    return new Promise(resolve => { answer = resolve; });
  });
  try {
    render(<PlansWorkspace />);
    await editTemplate();
    submitTemplate();
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(storedWhenSent).toContain(mocks.save.mock.calls[0][0].operation_id);
    expect(screen.queryByText(RECOVERY)).toBeNull();
    expect(watch.scrolled).toEqual([]);
    expectEconomicActionsBlocked();
    expect(screen.getByRole("button", { name: "Set CNY cost prices" })).toBeDisabled();
    // 转圈只在按下去的那个按钮上。
    expect(screen.getByRole("button", { name: "Save template" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Review server preview" })).not.toHaveAttribute("aria-busy");
    answer({ ...snapshot.plan });
    await screen.findByText("Plan template saved");
    expect(screen.queryByText(RECOVERY)).toBeNull();
    expect(sessionStorage.getItem("dt:plans:pending:admin")).toBeNull();
  } finally { watch.stop(); }
});

it("brings the recovery panel into view once a save ends without a known result", async () => {
  const watch = watchScrolling();
  mocks.save.mockRejectedValueOnce(new TypeError("lost response"));
  try {
    render(<PlansWorkspace />);
    await editTemplate();
    submitTemplate();
    const panel = await screen.findByText(RECOVERY);
    await waitFor(() => expect(watch.scrolled.some(element => element.contains(panel))).toBe(true));
    expect(sessionStorage.getItem("dt:plans:pending:admin")).toContain(mocks.save.mock.calls[0][0].operation_id);
    expectEconomicActionsBlocked();
  } finally { watch.stop(); }
});

it("shows the preview spinner on the button that was pressed, not on Save template", async () => {
  let answer: (value: unknown) => void = () => undefined;
  mocks.preview.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Higher · v3/ });
  fireEvent.change(screen.getByLabelText("Student"), { target: { value: "student" } });
  fireEvent.change(screen.getByLabelText("Operation"), { target: { value: "upgrade" } });
  fireEvent.change(screen.getByLabelText("Saved enabled version"), { target: { value: "higher:3" } });
  fireEvent.change(screen.getByLabelText("Actual purchase or approval source"), { target: { value: "Offline source" } });
  fireEvent.click(screen.getByRole("button", { name: "Review server preview" }));
  expect(screen.getByRole("button", { name: "Review server preview" })).toHaveAttribute("aria-busy", "true");
  expect(screen.getByRole("button", { name: "Save template" })).not.toHaveAttribute("aria-busy");
  expectEconomicActionsBlocked();
  answer({ action: "upgrade", account_id: "student", template: higher, snapshot, period_id: snapshot.period_id, entitlement_revision: 7, delta_units: "50000000", new_week_remaining_units: "20000000", started_at: snapshot.started_at, expires_at: snapshot.expires_at });
  await screen.findByRole("dialog", { name: "Confirm plan upgrade" });
});

it("keeps the reviewed rates on screen while they are read again, and drops them with their digest when that fails", async () => {
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Starter · v1/ });
  fireEvent.click(screen.getByRole("button", { name: /Starter · v1/ }));
  const review = () => screen.getByRole("button", { name: "Review server-generated rates" });
  fireEvent.click(review());
  await waitFor(() => expect(mocks.rates).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(review()).toBeEnabled());
  const rates = () => screen.getByLabelText("Read-only model rates");
  expect(rates()).toHaveTextContent("Rate: input: 1");
  let fail: (cause: unknown) => void = () => undefined;
  mocks.rates.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
  fireEvent.click(review());
  expect(rates()).toHaveTextContent("Rate: input: 1");
  expect(screen.getByRole("button", { name: "Save template" })).toBeDisabled();
  fail(new TypeError("offline"));
  await screen.findByRole("alert");
  expect(rates()).toBeEmptyDOMElement();
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Must not be saved" } });
  fireEvent.submit(screen.getByLabelText("Name").closest("form")!);
  expect(mocks.save).not.toHaveBeenCalled();
});

it("opens the pricing page at its top and comes back to the button that opened it", async () => {
  const watch = watchScrolling();
  try {
    render(<PlansWorkspace />);
    await screen.findByRole("button", { name: /Starter · v1/ });
    fireEvent.click(screen.getByRole("button", { name: "Set CNY cost prices" }));
    const region = await screen.findByRole("region", { name: "CNY cost prices" });
    expect(watch.scrolled).toEqual([region]);
    fireEvent.click(screen.getByRole("button", { name: "Return to plan draft" }));
    expect(watch.scrolled.slice(1)).toEqual([screen.getByRole("button", { name: "Set CNY cost prices" })]);
  } finally { watch.stop(); }
});

it("keeps the pricing recovery panel away while a first price save is on its way, with its snapshot stored", async () => {
  let answer: (value: unknown) => void = () => undefined;
  mocks.priceSave.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
  await openPricing(); await reviewPrice();
  fireEvent.click(screen.getByRole("button", { name: "Save price version" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(mocks.priceSave).toHaveBeenCalledTimes(1));
  expect(sessionStorage.getItem("dt:plans:pending:admin:price")).toContain(mocks.priceSave.mock.calls[0][0].operation_id);
  expect(screen.queryByText(RECOVERY)).toBeNull();
  expect(screen.getByRole("button", { name: "Return to plan draft" })).toBeDisabled();
  answer({ ...priceVersion, version: "price-v2", revision: 2 });
  await screen.findByText("Price version saved · price-v2");
});

it("explains next to the model list why a catalog model cannot be put on a plan", async () => {
  mocks.admin.mockResolvedValue({
    templates: [snapshot.plan],
    accounts: [{ account_id: "student", username: "Learner", snapshot }],
    models: [{ profile_id: "profile", model_id: "tutor", model: "Tutor", available_meter_ids: ["trusted"] }],
    unavailable_models: [{ profile_id: "relay", model_id: "flash", model: "flash", profile_name: "Relay", reason: "Declare this model's context window to sell it" }],
  });
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Starter · v1/ });
  expect(screen.getByText("1 catalog model cannot be sold to students yet")).toBeInTheDocument();
  expect(screen.getByText("Declare this model's context window to sell it")).toBeInTheDocument();
  // The sellable model is still the only one that can be ticked.
  expect(screen.getAllByRole("checkbox", { name: /Tutor/ })).toHaveLength(1);
});

// ---- 价格表单 ----
const card = (name: string) => screen.getByRole("region", { name });
async function openForm() {
  await openPricingForm();
  await screen.findByRole("region", { name: "Second" });
}
const sentDocument = () => JSON.parse(mocks.pricePreview.mock.calls.at(-1)![0].document);

it("shows the saved price of a model and an empty card for one without a price", async () => {
  await openForm();
  expect(screen.getByRole("button", { name: "Price form" })).toHaveAttribute("aria-pressed", "true");
  const tutor = card("Tutor");
  expect(within(tutor).getByDisplayValue("https://example.invalid/prices")).toBeInTheDocument();
  expect(within(tutor).getByLabelText("Price category: input · CNY per million tokens")).toHaveValue("0.123456");
  expect(within(tutor).getByLabelText("Price category: cache_read · CNY per million tokens")).toHaveValue("0.010001");
  expect(within(tutor).getByText("openai · exact-model")).toBeInTheDocument();
  expect(within(card("Second")).getByText("No price yet. A model without a price cannot be put in a plan.")).toBeInTheDocument();
  expect(screen.queryByLabelText("JSON price document")).toBeNull();
});

it("builds the price document from the form, leaving the untouched model exactly as saved", async () => {
  await openForm();
  const second = card("Second");
  fireEvent.click(within(second).getByRole("button", { name: "Set a price" }));
  fireEvent.click(screen.getByRole("button", { name: "Validate and review price differences" }));
  await screen.findByText("Fix the highlighted fields first.");
  expect(within(second).getByText("Enter the web page the prices came from, starting with http:// or https://.")).toBeInTheDocument();
  expect(within(second).getAllByText("Enter the price in yuan, with at most 6 decimals.")).toHaveLength(2);
  expect(mocks.pricePreview).not.toHaveBeenCalled();
  fireEvent.change(within(second).getByLabelText("Price source page"), { target: { value: "https://relay.example/prices" } });
  fireEvent.change(within(second).getByLabelText("Price category: input · CNY per million tokens"), { target: { value: "2" } });
  fireEvent.change(within(second).getByLabelText("Price category: output · CNY per million tokens"), { target: { value: "8" } });
  fireEvent.click(screen.getByRole("button", { name: "Validate and review price differences" }));
  await screen.findByRole("button", { name: "Save price version" });
  const document = sentDocument();
  expect(mocks.pricePreview.mock.calls[0][0]).toMatchObject({ base_price_version: "price-v1", expected_revision: 1 });
  expect(document.entries).toHaveLength(2);
  expect(document.entries[0]).toEqual(priceDocument.entries[0]);
  expect(document.entries[1]).toMatchObject({ provider_name: "openai", profile_id: "profile", model_id: "second", supplier_model: "second-model", source_url: "https://relay.example/prices" });
  expect(document.entries[1].pricing.categories.input).toEqual({ status: "priced", price_cny: "2.000000" });
  expect(document.entries[1].pricing.categories.reasoning).toMatchObject({ status: "included", included_in: "output" });
  expect(document.entries[1].effective_from).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00Z$/);
});

it("saves the form's document with the server digest, then shows the new version's prices", async () => {
  await openForm();
  fireEvent.change(within(card("Tutor")).getByLabelText("Price category: output · CNY per million tokens"), { target: { value: "0.3" } });
  fireEvent.click(screen.getByRole("button", { name: "Validate and review price differences" }));
  await screen.findByRole("button", { name: "Save price version" });
  expect(sentDocument().entries[0].pricing.categories.output).toEqual({ status: "priced", price_cny: "0.300000" });
  fireEvent.click(screen.getByRole("button", { name: "Save price version" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }));
  await screen.findByText("Price version saved · price-v2");
  const body = mocks.priceSave.mock.calls[0][0];
  expect(body).toMatchObject({ base_price_version: "price-v1", expected_revision: 1, preview_digest: "review-digest", save_as: "ready" });
  expect(JSON.parse(body.document).entries[0].pricing.categories.output.price_cny).toBe("0.300000");
  expect(mocks.save).not.toHaveBeenCalled();
});

it("does not review an empty form, and changing a field drops a stale review", async () => {
  await openForm();
  fireEvent.click(within(card("Tutor")).getByRole("button", { name: "Remove this price" }));
  fireEvent.click(screen.getByRole("button", { name: "Validate and review price differences" }));
  await screen.findByText("Set a price for at least one model before reviewing.");
  expect(mocks.pricePreview).not.toHaveBeenCalled();
  fireEvent.click(within(card("Tutor")).getByRole("button", { name: "Set a price" }));
  fireEvent.click(screen.getByRole("button", { name: "Validate and review price differences" }));
  await screen.findByRole("button", { name: "Save price version" });
  fireEvent.change(within(card("Tutor")).getByLabelText("Price category: input · CNY per million tokens"), { target: { value: "0.2" } });
  expect(screen.queryByRole("button", { name: "Save price version" })).toBeNull();
});

it("offers only the inclusions the meter understands and asks for a basis when one is used", async () => {
  await openForm();
  fireEvent.click(within(card("Second")).getByRole("button", { name: "Set a price" }));
  const second = card("Second");
  expect(within(second).getByLabelText("Price category: reasoning")).toHaveValue("included");
  expect(within(within(second).getByLabelText("Price category: reasoning")).getAllByRole("option").map(option => option.textContent)).toEqual(["Billed at the output price", "Priced separately", "Not used by this model"]);
  expect(within(within(second).getByLabelText("Price category: cache_write")).getAllByRole("option").map(option => option.textContent)).toEqual(["Billed at the input price", "Priced separately", "Not used by this model"]);
  expect(within(second).queryByLabelText("Price category: input")).toBeNull();
  fireEvent.change(within(second).getByLabelText("Price category: cache_read"), { target: { value: "priced" } });
  expect(within(second).getByLabelText("Price category: cache_read · CNY per million tokens")).toBeInTheDocument();
  fireEvent.change(within(second).getByLabelText("Basis for the choices above"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Validate and review price differences" }));
  await screen.findByText("Say where this comes from.");
});

it("keeps a price the form cannot express exactly as saved and lets the admin drop it", async () => {
  const daily = { ...priceDocument.entries[0], pricing: { kind: "daily_bands", timezone: "UTC", bands: [] } };
  mocks.pricing.mockResolvedValue({ ...pricingIndex, price_versions: [{ ...priceVersion, document: { ...priceDocument, entries: [daily] } }] });
  await openForm();
  const tutor = card("Tutor");
  expect(within(tutor).getByText(/uses conditions the form cannot show/)).toBeInTheDocument();
  fireEvent.click(within(card("Second")).getByRole("button", { name: "Set a price" }));
  fireEvent.change(within(card("Second")).getByLabelText("Price source page"), { target: { value: "https://relay.example/prices" } });
  fireEvent.change(within(card("Second")).getByLabelText("Price category: input · CNY per million tokens"), { target: { value: "1" } });
  fireEvent.change(within(card("Second")).getByLabelText("Price category: output · CNY per million tokens"), { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "Validate and review price differences" }));
  await screen.findByRole("button", { name: "Save price version" });
  expect(sentDocument().entries[0]).toEqual(daily);
  fireEvent.click(within(tutor).getByRole("button", { name: "Remove this price" }));
  expect(within(tutor).getByText("Removed from the new version.")).toBeInTheDocument();
});

it("shows the model a catalog entry cannot bind with its reason, without fields", async () => {
  mocks.models.mockResolvedValue({ models: [{ ...pricingModels[1], provider_name: "", supplier_model: "", reason: "The catalog model is unavailable" }] });
  mocks.pricing.mockResolvedValue({ ...pricingIndex, price_versions: [] , latest_price_version: null, current_price_version: null, price_revision: 0 });
  await openForm();
  expect(within(card("Second")).getByText(/This model cannot be priced yet/)).toHaveTextContent("The catalog model is unavailable");
  expect(within(card("Second")).queryByRole("button", { name: "Set a price" })).toBeNull();
});

it("switches to the JSON view with the generated document and back again without losing an edit", async () => {
  await openForm();
  fireEvent.change(within(card("Tutor")).getByLabelText("Price category: input · CNY per million tokens"), { target: { value: "0.5" } });
  fireEvent.click(screen.getByRole("button", { name: "JSON (advanced)" }));
  const textarea = await screen.findByLabelText("JSON price document");
  expect(JSON.parse((textarea as HTMLTextAreaElement).value).entries[0].pricing.categories.input.price_cny).toBe("0.500000");
  fireEvent.change(textarea, { target: { value: (textarea as HTMLTextAreaElement).value.replace("0.500000", "0.600000") } });
  fireEvent.click(screen.getByRole("button", { name: "Price form" }));
  expect(await screen.findByLabelText("Price category: input · CNY per million tokens")).toHaveValue("0.600000");
  fireEvent.click(screen.getByRole("button", { name: "JSON (advanced)" }));
  fireEvent.change(await screen.findByLabelText("JSON price document"), { target: { value: "{not json" } });
  fireEvent.click(screen.getByRole("button", { name: "Price form" }));
  await screen.findByText("Enter a valid JSON price document.");
  expect(screen.getByLabelText("JSON price document")).toBeInTheDocument();
});

it("falls back to the JSON view when the model list cannot be loaded", async () => {
  mocks.models.mockRejectedValue(new Error("offline"));
  await openPricingForm();
  await screen.findByText("The model list could not be loaded, so the form is unavailable. Refresh, or use the JSON view.");
  expect(screen.getByLabelText("JSON price document")).toBeInTheDocument();
});

it("speaks Chinese in the form", async () => {
  mocks.zh = true;
  render(<PlansWorkspace />);
  await screen.findByRole("button", { name: /Starter · v1/ });
  fireEvent.click(screen.getByRole("button", { name: /Starter · v1/ }));
  fireEvent.click(screen.getByRole("button", { name: zh["Set CNY cost prices"] }));
  const second = await screen.findByRole("region", { name: "Second" });
  fireEvent.click(within(second).getByRole("button", { name: zh["Set a price"] }));
  expect(within(second).getByLabelText(zh["Price category: reasoning"])).toHaveDisplayValue(zh["Billed at the output price"]);
  expect(screen.getByRole("button", { name: zh["JSON (advanced)"] })).toBeInTheDocument();
});
