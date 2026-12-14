/** 价格文档（服务端规范化后的 JSON）在对照界面里的一行摘要。文档是外来数据，字段都按「可能缺」处理。 */
export type JsonRecord = Record<string, unknown>;
type Translate = (key: string) => string;

export const asRecord = (value: unknown): JsonRecord => value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
export const documentEntries = (document: JsonRecord | null | undefined): JsonRecord[] => Array.isArray(document?.entries) ? document.entries.filter(entry => entry && typeof entry === "object" && !Array.isArray(entry)) as JsonRecord[] : [];
export const findEntry = (document: JsonRecord | null | undefined, profileId: string, modelId: string) => documentEntries(document).find(entry => String(entry.profile_id ?? "") === profileId && String(entry.model_id ?? "") === modelId);
export const categorySummary = (categories: unknown, t: Translate) => {
  const values = asRecord(categories);
  return ["input", "output", "cache_read", "cache_write", "reasoning"].map(category => {
    const item = asRecord(values[category]);
    const status = String(item.status ?? "unknown");
    const label = t(`Rate: ${category}`);
    if (status === "priced") return `${label}: ${status} ${String(item.price_cny ?? "—")} CNY`;
    if (status === "included") return `${label}: ${status} (${String(item.included_in ?? "—")})`;
    return `${label}: ${status}`;
  }).join(" · ");
};
export const entrySummary = (document: JsonRecord | null | undefined, entry: JsonRecord | undefined, t: Translate) => {
  if (!entry) return "—";
  const pricing = asRecord(entry.pricing);
  const kind = String(pricing.kind ?? "unknown");
  if (kind === "daily_bands" && Array.isArray(pricing.bands)) {
    const bands = pricing.bands.map(band => {
      const value = asRecord(band);
      return `${String(value.start ?? "—")}–${String(value.end ?? "—")}: ${categorySummary(value.categories, t)}`;
    }).join(" · ");
    return `unit ${String(document?.unit ?? "—")}; ${kind}; ${bands || "unknown"}`;
  }
  return `unit ${String(document?.unit ?? "—")}; ${kind}; ${categorySummary(pricing.categories, t)}`;
};
