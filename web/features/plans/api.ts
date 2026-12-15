import { apiUrl, requestJson } from "@/shared/api/client";
import { ApiError } from "@/shared/api/errors";
import type { ActionPreview, AdminPlans, PlanAction, PlanOperation, PlanSnapshot, Settlement, TemplateVersion } from "./types";
import type { DisabledMeter, PendingAction, PendingAttempt, RelayStatus, UsageAttempts, UsageGroupBy, UsageSummary } from "./types";
import type { ConversionSaveRequest, ConversionVersion, PricePreview, PricingModelOption, PricePreviewRequest, PriceSaveRequest, PriceVersion, PricingIndex, RatesPreview, RatesPreviewRequest } from "./types";

// 聊天页里输入框、起始建议、额度卡片各自用 usePlanAdmission 取余额，页面一打开、
// 窗口一回到前台、每 15 秒的轮询都会挤在几毫秒内各发一次同样的请求。紧挨着发出的
// 请求共用同一次，服务器上每个学生每次只算一遍快照。超过这个间隔就是新的一次，
// 套餐刚变动时的主动刷新不会拿到旧数据。
const MY_PLAN_SHARE_WINDOW_MS = 100;
let myPlanShared: { startedAt: number; promise: Promise<PlanSnapshot> } | null = null;

export function fetchMyPlan(signal?: AbortSignal): Promise<PlanSnapshot> {
  if (signal) return requestJson<PlanSnapshot>(apiUrl("/api/plans/me"), { signal, cache: "no-store" });
  const now = Date.now();
  if (myPlanShared && now - myPlanShared.startedAt < MY_PLAN_SHARE_WINDOW_MS) return myPlanShared.promise;
  const promise = requestJson<PlanSnapshot>(apiUrl("/api/plans/me"), { cache: "no-store" });
  const shared = { startedAt: now, promise };
  myPlanShared = shared;
  const release = () => {
    if (myPlanShared === shared) myPlanShared = null;
  };
  promise.then(release, release);
  return promise;
}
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
export const fetchPricingModels = () =>
  requestJson<{ models: PricingModelOption[] }>(apiUrl("/api/plans/pricing/models"), { cache: "no-store" });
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

function adminPost<Result>(path: string, body: object) {
  return requestJson<Result>(apiUrl(`/api/plans/${path}`), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
}
const query = (params: Record<string, string | number | null | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value != null && value !== "") search.set(key, String(value));
  return search.toString() ? `?${search}` : "";
};
export const fetchPendingAttempts = () =>
  requestJson<PendingAttempt[]>(apiUrl("/api/plans/admin/pending"), { cache: "no-store" });
export const resolvePendingAttempt = (attemptId: string, action: PendingAction, reason: string) =>
  adminPost<Record<string, unknown>>(`admin/pending/${encodeURIComponent(attemptId)}/resolve`, { action, reason });
export const reconcileOperation = (operationId: string) =>
  adminPost<Settlement>(`operations/${encodeURIComponent(operationId)}/reconcile`, {});
export const fetchDisabledMeters = () =>
  requestJson<DisabledMeter[]>(apiUrl("/api/plans/admin/meters"), { cache: "no-store" });
export const restoreMeter = (meterId: string, reason: string) =>
  adminPost<{ meter_id: string; restored: boolean }>("admin/meters/restore", { meter_id: meterId, reason });
export const fetchUsageSummary = (params: { since?: string; until?: string; group_by: UsageGroupBy }) =>
  requestJson<UsageSummary>(apiUrl(`/api/plans/admin/usage${query(params)}`), { cache: "no-store" });
export const fetchUsageAttempts = (params: { since?: string; until?: string; account_id?: string; model_id?: string; status?: string; offset: number; limit: number }) =>
  requestJson<UsageAttempts>(apiUrl(`/api/plans/admin/usage/attempts${query(params)}`), { cache: "no-store" });
export const fetchRelayStatus = () =>
  requestJson<RelayStatus[]>(apiUrl("/api/plans/admin/relays"), { cache: "no-store" });

/** CNY yuan text from the server; null is unknown and never shown as zero. */
export const formatCny = (value: string | null | undefined, unknown: string) =>
  value == null ? unknown : `¥${value.replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1")}`;

// 一个语言只造一次格式化器：学生列表一屏要格式化几百次点数，每次都 new Intl.NumberFormat 太贵。
const numberFormats = new Map<string, { format: Intl.NumberFormat; decimal: string }>();
function numberFormat(locale: string) {
  let entry = numberFormats.get(locale);
  if (!entry) {
    const format = new Intl.NumberFormat(locale);
    entry = { format, decimal: format.formatToParts(1.1).find(part => part.type === "decimal")?.value ?? "." };
    numberFormats.set(locale, entry);
  }
  return entry;
}

/** Keep the fractional digits as text; integer units never pass through float. */
export function formatPoints(units: string | null | undefined, locale = "zh-CN") {
  if (units == null || !/^\d+$/.test(units)) return "—";
  const value = units.padStart(7, "0");
  const fraction = value.slice(-6).replace(/0+$/, "");
  const { format, decimal } = numberFormat(locale);
  return format.format(BigInt(value.slice(0, -6))) + (fraction ? decimal + fraction : "");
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
  reason_required: "Enter the reason for this manual action.",
  resolution_conflict: "This attempt was already resolved with a different action.",
  attempt_not_pending: "This attempt is no longer pending. Refresh the list.",
  attempt_missing: "This attempt no longer exists. Refresh the list.",
  receipt_conflict: "The saved server receipt conflicts and needs manual handling.",
  usage_query_invalid: "Check the time range.",
};

/** Product feedback uses known codes; server messages may contain private diagnostics. */
export function planErrorKey(error: unknown, fallback = "The plan operation could not be completed. Please retry.") {
  return error instanceof ApiError && Object.hasOwn(planErrorKeys, error.code) ? planErrorKeys[error.code] : fallback;
}

/**
 * The message for a failed "Review server preview" of an activation, upgrade or add-on.
 * A price saved after the template (even a draft) makes the template's frozen prices
 * stale; the generic pricing text talks about saving prices, which is not what to do here.
 */
export function previewErrorKey(error: unknown): string {
  if (error instanceof ApiError && error.code === "pricing_conflict") {
    return "The prices changed after this template was saved. Save the template again so it uses the current prices, then review again.";
  }
  return planErrorKey(error, "Failed to load plan preview");
}

/**
 * Why a call is pending or a meter was switched off, in words an administrator can act on.
 * The server writes these as short codes; an unknown code is shown as it is.
 */
const attemptReasonKeys: Record<string, string> = {
  worker_lost: "The server restarted or stopped while this call was running, so its final usage is unknown.",
  stale_in_flight: "The call was still waiting for its final usage after 30 minutes, usually because the server stopped while it ran.",
  reliable_final_usage_missing: "The provider did not return a reliable final usage figure.",
  usage_categories_invalid: "The usage figures include a category this plan does not price.",
  upper_bound_exceeded: "The final usage was higher than the points reserved for the call.",
  raw_token_contract_exceeded: "The provider reported more tokens than the model's declared context window or output cap.",
  raw_usage_unavailable: "The provider's raw usage was missing or could not be read.",
  thinking_not_disabled: "The provider ignored the request to turn thinking off and returned reasoning usage.",
  provider_dispatch_failed: "The request may have reached the provider, but the connection broke before usage came back.",
  opaque_sdk_raw_usage_unavailable: "This call path cannot report the provider's raw usage.",
  unmetered_raw_usage_unavailable: "This call path cannot report the provider's raw usage.",
  stream_interrupted: "The streamed answer was interrupted before the final usage arrived.",
  stream_ended_without_raw_usage: "The streamed answer ended without a final usage report.",
  stream_closed_without_raw_usage: "The streamed answer ended without a final usage report.",
  stream_drain_failed: "The stream was closed early and the rest could not be read to get the final usage.",
  stream_drain_timeout: "The stream was closed early and the rest could not be read to get the final usage.",
  stream_drain_cancelled: "The stream was closed early and the rest could not be read to get the final usage.",
  settlement_failed: "Writing the final usage to the ledger failed.",
  server_receipt_missing: "There is no saved server receipt for this call.",
  server_receipt_conflict: "The saved server receipt conflicts with the call and needs manual handling.",
};

/** The English key of a plain-language reason, or null when the code is not known. */
export function attemptReasonKey(code: string | null | undefined): string | null {
  return code && Object.hasOwn(attemptReasonKeys, code) ? attemptReasonKeys[code] : null;
}

const meterReasonHints: Record<string, string> = {
  upper_bound_exceeded: "Compare the provider's bill with the points consumed, then restore.",
  raw_token_contract_exceeded: "Check the model's context window in Settings, Models, then restore.",
  thinking_not_disabled: "Check that the provider turns thinking off for this model, then restore.",
};

/** What to check before restoring a meter that was switched off, or null when there is no advice. */
export function meterReasonHint(code: string | null | undefined): string | null {
  return code && Object.hasOwn(meterReasonHints, code) ? meterReasonHints[code] : null;
}
