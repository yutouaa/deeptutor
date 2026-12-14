import { formatPoints } from "./api";
import type { ModelIdentity, PlanAction, PricingReference, TemplateVersion } from "./types";

/** 套餐页模板表单的草稿：所有数字都存成字符串，点数不经过浮点数。 */
export type Draft = {
  kind: "plan" | "addon"; name: string; enabled: boolean; level: string;
  total_points: string; weekly_points: string; duration_days: string;
  grant_points: string; models: ModelIdentity[]; price: string; pricing_ref: PricingReference | null;
};

export const freshDraft = (kind: Draft["kind"]): Draft => ({
  kind, name: "", enabled: true, level: "", total_points: "", weekly_points: "", duration_days: "",
  grant_points: "", models: [], price: "", pricing_ref: null,
});

/** 服务端的整数单位转成表单里的点数文本（不带千分位）。 */
const pointsText = (units: string | null) => units == null ? "" : formatPoints(units, "en-US").replaceAll(",", "");

export const draftFromTemplate = (template: TemplateVersion): Draft => ({
  kind: template.kind, name: template.name, enabled: template.enabled,
  level: template.level?.toString() ?? "", duration_days: template.duration_days?.toString() ?? "",
  total_points: pointsText(template.total_units), weekly_points: pointsText(template.weekly_units), grant_points: pointsText(template.grant_units),
  models: template.models.map(model => ({ profile_id: model.profile_id, model_id: model.model_id })),
  price: template.price ?? "", pricing_ref: template.pricing_ref ?? null,
});

/** 价格最多两位小数；空表示没定价（不是免费）。 */
export const isValidPrice = (price: string) => price === "" || /^[0-9]+(\.[0-9]{1,2})?$/.test(price);

/**
 * 保存模板时发给服务端的内容（不含 operation_id，由调用方生成）。
 * 套餐模板才带等级、天数、点数和模型；加包只带固定点数。
 * `selected` 是正在改的已存版本，新建时为 null；它的 revision 用来防覆盖。
 */
export function templateSaveBody(draft: Draft, selected: Pick<TemplateVersion, "template_id" | "revision"> | null) {
  const plan = draft.kind === "plan";
  return {
    ...draft, name: draft.name.trim(), level: plan ? Number(draft.level) : null,
    duration_days: plan ? Number(draft.duration_days) : null,
    total_points: plan ? draft.total_points : null,
    weekly_points: plan ? draft.weekly_points : null,
    grant_points: draft.kind === "addon" ? draft.grant_points : null,
    models: plan ? draft.models.map(({ profile_id, model_id }) => ({ profile_id, model_id })) : [], price: draft.price || null, currency: "CNY",
    pricing_ref: plan ? draft.pricing_ref : null,
    template_id: selected?.template_id ?? null,
    expected_revision: selected?.revision ?? null,
  };
}

/**
 * 「学生套餐操作」里这个操作能选的模板：只列启用的最新版本。
 * 加包选加包；开通和升级选套餐，升级还得比学生当前的套餐等级高（没有当前套餐就一个都不让选）。
 */
export function operationTemplates<T extends Pick<TemplateVersion, "kind" | "enabled" | "level">>(
  latest: readonly T[], action: PlanAction, currentLevel: number | null | undefined,
): T[] {
  return latest.filter(template => template.enabled && (action === "addon"
    ? template.kind === "addon"
    : template.kind === "plan" && (action !== "upgrade" || (template.level ?? 0) > (currentLevel ?? Infinity))));
}
