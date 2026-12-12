import type { TemplateVersion } from "./types";

export type SetupStepId = "model" | "template" | "student" | "plan";

export interface SetupStep {
  id: SetupStepId;
  done: boolean;
  /** 还没做完时，去哪里做。 */
  href: string;
}

export interface SetupInput {
  /** 目录里有可信计量器、能挂进套餐的模型数。 */
  sellableModels: number;
  /** 目录里有、但没有可信计量器所以不能卖的模型数。 */
  unsellableModels: number;
  /** 套餐接口返回的全部模板版本（同一个模板的每个版本各一条）。 */
  templates: ReadonlyArray<Pick<TemplateVersion, "template_id" | "version" | "kind" | "enabled">>;
  /** 非管理员账号数。 */
  students: number;
  /** 套餐生效中的学生数。 */
  plansInForce: number;
}

/** 每个模板只看最新版本：旧版本还开着、最新版本已停用，不算有可用的套餐模板。 */
function hasEnabledPlanTemplate(templates: SetupInput["templates"]): boolean {
  const latest = new Map<string, SetupInput["templates"][number]>();
  for (const template of templates) {
    const seen = latest.get(template.template_id);
    if (!seen || template.version > seen.version) latest.set(template.template_id, template);
  }
  return [...latest.values()].some((template) => template.kind === "plan" && template.enabled);
}

/**
 * 第一次上线前管理员要依次做的四件事，由现有数据推出来，不另存状态：
 * 有一个能卖的模型、有一个启用的套餐模板、有学生账号、有学生的套餐在生效。
 */
export function buildSetupSteps(input: SetupInput): SetupStep[] {
  return [
    {
      id: "model",
      done: input.sellableModels > 0,
      // 目录里已经有模型、只是卖不了：套餐页会列出原因；一个都没有：去模型设置添加。
      href: input.unsellableModels > 0 ? "/admin/plans" : "/settings/llm",
    },
    { id: "template", done: hasEnabledPlanTemplate(input.templates), href: "/admin/plans" },
    { id: "student", done: input.students > 0, href: "/admin/users" },
    { id: "plan", done: input.plansInForce > 0, href: "/admin/plans" },
  ];
}

export function setupComplete(steps: readonly SetupStep[]): boolean {
  return steps.every((step) => step.done);
}
