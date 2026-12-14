import type { TemplateVersion } from "./types";

/** 每个模板只留最新版本（同一模板的每个版本各一条），保持第一次出现的顺序。 */
export function latestTemplates<T extends Pick<TemplateVersion, "template_id" | "version">>(templates: readonly T[]): T[] {
  const latest = new Map<string, T>();
  for (const template of templates) {
    const seen = latest.get(template.template_id);
    if (!seen || seen.version < template.version) latest.set(template.template_id, template);
  }
  return [...latest.values()];
}
