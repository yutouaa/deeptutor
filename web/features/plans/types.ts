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
