import type { components } from "@/contracts/generated/api";

export type Units = string;
export interface ModelIdentity {
  profile_id: string;
  model_id: string;
}
export interface PublicPlanModel extends ModelIdentity {
  label?: string;
  rates_units: Record<string, Units>;
}
export interface PlanModel extends PublicPlanModel { meter_id?: string }
export interface PricingReference {
  price_version: string;
  conversion_version: string;
  expected_price_revision: number;
  expected_conversion_revision: number;
  rate_preview_digest: string;
}
export interface TemplateVersion {
  template_id: string;
  version: number;
  revision: number;
  kind: "plan" | "addon";
  name: string;
  enabled: boolean;
  level: number | null;
  total_units: Units | null;
  weekly_units: Units | null;
  grant_units: Units | null;
  duration_days: number | null;
  models: PlanModel[];
  price: string | null;
  currency: "CNY";
  pricing_ref?: PricingReference | null;
}
export type PublicPlan = Pick<TemplateVersion, "template_id" | "version" | "name" | "level" | "total_units" | "weekly_units" | "duration_days"> & { models: PublicPlanModel[] };
export type PointPool = components["schemas"]["PointPool"];
export type PlanSnapshot = Omit<components["schemas"]["PlanSnapshot"], "plan" | "totals"> & {
  plan: PublicPlan | null;
  totals: {
    addon_available_units: Units; held_units: Units; pending_units: Units;
    normal_available_units: Units; admission_available_units: Units;
  };
};
export interface AdminPlans {
  templates: TemplateVersion[];
  accounts: Array<{ account_id: string; username: string; snapshot: PlanSnapshot }>;
  models: Array<{ profile_id: string; model_id: string; model: string; model_name?: string; available_meter_ids: string[] }>;
  /** 目录里有、但没有可信计量器所以不能卖的模型，连同服务端给的原因；旧服务端没有这个字段。 */
  unavailable_models?: Array<{ profile_id: string; model_id: string; model: string; model_name?: string; profile_name?: string; reason: string }>;
}
export type PlanAction = "activate" | "upgrade" | "addon";
export interface ActionPreview {
  action: PlanAction; account_id: string; period_id: string | null;
  entitlement_revision: number | null; template: TemplateVersion;
  snapshot: PlanSnapshot; delta_units: Units | null;
  new_week_remaining_units: Units | null;
  started_at: string; expires_at: string;
}
export type PlanOperation = components["schemas"]["OperationResult"] & { partial_result?: Record<string, unknown> | null };
export interface Settlement {
  state: "running" | "settled" | "pending_reconciliation" | "failed";
  attempts: Array<Record<string, unknown>>;
  held_units: Units; consumed_units: Units;
}

export interface PricingBlocker { path: string; reason: string }
export interface PriceVersion {
  version: string; revision: number; status: "draft" | "ready";
  document: Record<string, unknown>; blockers: PricingBlocker[];
  saved_at: string; actor: string; digest: string;
}
export interface ConversionVersion {
  version: string; revision: number; points_per_cny: string; saved_at: string; actor: string;
}
export interface PricingIndex {
  price_versions: PriceVersion[]; conversion_versions: ConversionVersion[];
  current_price_version: string | null; latest_price_version: string | null; price_revision: number;
  current_conversion_version: string | null; conversion_revision: number;
}
/** 价格表单的一行：目录里的一个模型，和价格文档里必须原样写的供应商名、实际型号；绑不出来时 reason 说明原因。 */
export interface PricingModelOption extends ModelIdentity {
  model_name: string; profile_name: string;
  provider_name: string; supplier_model: string; reason: string;
}
export interface PricePreviewRequest {
  base_price_version: string | null; expected_revision: number; document: string;
}
export interface PricePreview {
  document: Record<string, unknown>; blockers: PricingBlocker[];
  differences: Record<"added" | "changed" | "missing" | "mapping_changed", ModelIdentity[]>;
  preview_digest: string; binding_proofs: Record<string, unknown>;
  conversion_version: string | null; points_per_cny: string | null;
}
export interface PriceSaveRequest extends PricePreviewRequest {
  operation_id: string; preview_digest: string; save_as: "draft" | "ready";
}
export interface ConversionSaveRequest {
  operation_id: string; base_conversion_version: string | null;
  expected_revision: number; points_per_cny: string;
}
export interface RatesPreviewRequest {
  price_version: string; conversion_version: string;
  expected_price_revision: number; expected_conversion_revision: number; models: ModelIdentity[];
}
export interface RatesPreview extends Omit<RatesPreviewRequest, "models"> {
  models: PlanModel[]; blockers: PricingBlocker[]; rate_preview_digest: string;
}

// 运营后台（openspec/changes/admin-ops-console）
export interface PendingAttempt {
  attempt_id: string; operation_id: string; account_id: string; username: string | null;
  profile_id: string; model_id: string; meter_id: string; reason: string | null;
  upper_bound_units: Units; created_at: string | null; sent_at: string | null;
}
export type PendingAction = "charge_upper_bound" | "release";
export interface DisabledMeter { meter_id: string; reason: string }
export type UsageGroupBy = "account" | "model" | "relay";
export interface UsageBucket {
  calls: number; settled: number; released: number; pending: number; running: number;
  /** Dropped when switching relays: free for the student, part of `released`. */
  waived: number;
  /** Those of `waived` whose real usage never came back; not in `cost_cny`. */
  waived_unknown: number;
  /** Input includes the cached part; calls whose final usage was never read add nothing. */
  /** 空表示这一组没有一次读到最终用量。 */
  input_tokens: number | null; cached_tokens: number | null; output_tokens: number | null;
  consumed_units: Units; cost_cny: string | null;
}
export interface UsageSummary {
  group_by: UsageGroupBy; currency: "CNY"; total: UsageBucket;
  groups: Array<UsageBucket & { key: string; label?: string | null }>;
}
export type AttemptStatus = "reserved" | "dispatching" | "pending_reconciliation" | "settled" | "released";
export interface UsageAttempt {
  attempt_id: string; operation_id: string; account_id: string; username: string | null;
  profile_id: string; model_id: string; meter_id: string; status: AttemptStatus;
  /** What the administrator called them in the model catalog. */
  model_name: string; relay_name: string;
  /** Null when the final usage was never read. */
  input_tokens: number | null; cached_tokens: number | null; output_tokens: number | null;
  upper_bound_units: Units; consumed_units: Units; cost_cny: string | null;
  created_at: string | null; settled_at: string | null; pending_reason: string | null;
  manual_action: PendingAction | null; waived: boolean;
}
export interface UsageAttempts { total: number; currency: "CNY"; items: UsageAttempt[] }
export interface RelayStatus {
  profile_id: string; model_id: string; relay_name: string; model_name: string; balance_ratio: number | null; balance_age_seconds: number | null;
  unavailable_seconds: number; unavailable_reason: string | null; server_errors: number;
  rate_limits: number; average_seconds: number | null; samples: number; consecutive_failures: number;
}
