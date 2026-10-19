import { apiUrl, requestJson } from "@/shared/api/client";
import { ApiError } from "@/shared/api/errors";
import type { ActionPreview, AdminPlans, PlanAction, PlanOperation, PlanSnapshot, Settlement, TemplateVersion } from "./types";
import type { ConversionSaveRequest, ConversionVersion, PricePreview, PricePreviewRequest, PriceSaveRequest, PriceVersion, PricingIndex, RatesPreview, RatesPreviewRequest } from "./types";

export const fetchMyPlan = (signal?: AbortSignal) =>
  requestJson<PlanSnapshot>(apiUrl("/api/plans/me"), { signal, cache: "no-store" });
export const fetchAdminPlans = () =>
  requestJson<AdminPlans>(apiUrl("/api/plans/admin"), { cache: "no-store" });
export const fetchPlanOperation = (id: string) =>
  requestJson<PlanOperation>(apiUrl(`/api/plans/operations/${encodeURIComponent(id)}`), { cache: "no-store" });
export const fetchSettlement = (id: string) =>
  requestJson<Settlement>(apiUrl(`/api/plans/operations/${encodeURIComponent(id)}/settlement`), { cache: "no-store" });
export function saveTemplate(body: Record<string, unknown>) {
  return requestJson<TemplateVersion>(apiUrl("/api/plans/templates"), {
    signal: AbortSignal.timeout(15000),
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}
export function previewPlanAction(body: { action: PlanAction; account_id: string; template_id: string; version: number }) {
  return requestJson<ActionPreview>(apiUrl("/api/plans/preview"), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
}
export function applyPlanAction(body: Record<string, unknown>) {
  return requestJson<Record<string, unknown>>(apiUrl("/api/plans/actions"), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
}

export const fetchPricing = () =>
  requestJson<PricingIndex>(apiUrl("/api/plans/pricing"), { cache: "no-store" });
function pricingPost<Result>(path: string, body: object) {
  return requestJson<Result>(apiUrl(`/api/plans/pricing/${path}`), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
}
export const previewPricing = (body: PricePreviewRequest) => pricingPost<PricePreview>("preview", body);
export const savePriceVersion = (body: PriceSaveRequest) => pricingPost<PriceVersion>("versions", body);
export const saveConversionVersion = (body: ConversionSaveRequest) => pricingPost<ConversionVersion>("conversions", body);
export const previewModelRates = (body: RatesPreviewRequest) => pricingPost<RatesPreview>("rates-preview", body);

/** Keep the fractional digits as text; integer units never pass through float. */
export function formatPoints(units: string | null | undefined, locale = "zh-CN") {
  if (units == null || !/^\d+$/.test(units)) return "—";
  const value = units.padStart(7, "0");
  const fraction = value.slice(-6).replace(/0+$/, "");
  const integer = new Intl.NumberFormat(locale).format(BigInt(value.slice(0, -6)));
  const separator = new Intl.NumberFormat(locale).formatToParts(1.1).find(part => part.type === "decimal")?.value ?? ".";
  return integer + (fraction ? separator + fraction : "");
}

export function operationIsUnknown(error: unknown) {
  return !(error instanceof ApiError && error.status != null && error.status < 500 && error.status !== 408);
}

const planErrorKeys: Record<string, string> = {
  revision_conflict: "The saved version changed. Refresh and review it before confirming again.",
  pricing_invalid: "Check the JSON price document, category evidence and conversion rule.",
  pricing_conflict: "Pricing versions changed. Refresh and preview again before saving.",
  pricing_unavailable: "Select the current ready price version and saved conversion rule.",
  binding_changed: "The model binding changed. Ask the administrator to review a new price version.",
  operation_conflict: "This operation ID has different content. Check the original operation.",
  operation_forbidden: "You do not have permission to access this operation.",
  template_invalid: "Check the template fields, CNY price and point rates.",
  template_unavailable: "This saved template is unavailable for new operations.",
  plan_overlap: "This account already has an active plan.",
  upgrade_invalid: "Choose a higher-level plan without reducing its total or weekly points.",
  source_required: "Enter the actual purchase or approval source.",
  plan_missing: "No active plan has been opened for this account.",
  plan_expired: "This plan has expired. Review the current account plan.",
  model_forbidden: "This model is not available in the current plan.",
  meter_disabled: "This model has no available trusted meter.",
  meter_unavailable: "This model has no available trusted meter.",
  ledger_inconsistent: "The point ledger needs reconciliation. Contact the administrator.",
  ledger_unavailable: "The point ledger is temporarily unavailable. Query the original operation before retrying.",
  billing_identity_missing: "Unable to confirm account access.",
  account_unavailable: "Unable to confirm account access.",
  admin_required: "Only an administrator can manage plans.",
  browser_storage_unavailable: "The operation could not be saved in this browser. No request was sent.",
  http_401: "Unable to confirm account access.",
  http_403: "Only an administrator can manage plans.",
  http_422: "Check the template fields, CNY price and point rates.",
  http_429: "Too many requests. Confirm the original result before trying again.",
};

/** Product feedback uses known codes; server messages may contain private diagnostics. */
export function planErrorKey(error: unknown, fallback = "The plan operation could not be completed. Please retry.") {
  return error instanceof ApiError && Object.hasOwn(planErrorKeys, error.code) ? planErrorKeys[error.code] : fallback;
}
