/**
 * 价格表单的纯逻辑：把「每个模型填几个数」变成服务端认的价格文档，再把已存的文档读回表单。
 *
 * 服务端是唯一的裁判：这里生成的文档照旧走「校验并查看差异」那一步，由服务端逐行核对
 * 目录绑定、来源、五类计费状态。这里只做三件事：
 * 1. 生成的文档字段齐全、写法和服务端规范化后一致（价格补成 6 位小数），所以没改的行读回去再生成是原样；
 * 2. 表单写不出的条目（分时段价格、带额外字段的行、目录里已经没有的模型）原样保留，不因为用了表单就丢；
 * 3. 填错的地方在发请求前就指出来。
 *
 * 并入关系只有计量器认的三种：缓存读、缓存写并入输入，推理并入输出（services/llm/metrics.py）。
 * 表单只给这三种，不给别的组合，免得存下一个计量时才报错的价格。
 */
import { asRecord, documentEntries, findEntry, type JsonRecord } from "./pricing-summary";
import type { PricingModelOption } from "./types";

export const PRICE_CATEGORIES = ["input", "output", "cache_read", "cache_write", "reasoning"] as const;
export type PriceCategory = (typeof PRICE_CATEGORIES)[number];
/** priced：单独定价；included：并入另一类按那一类的价格算；not_applicable：这个模型没有这类用量。 */
export type CategoryMode = "priced" | "included" | "not_applicable";

export const INCLUDED_IN: Partial<Record<PriceCategory, PriceCategory>> = { cache_read: "input", cache_write: "input", reasoning: "output" };
export const OPTIONAL_CATEGORIES: PriceCategory[] = ["cache_read", "cache_write", "reasoning"];
const BASIS_SOURCE = "单一统一价，不分时段（价格表单生成）";

export interface RowFields {
  enabled: boolean;
  source_url: string;
  modes: Record<PriceCategory, CategoryMode>;
  prices: Record<PriceCategory, string>;
  /** 依据：一句话写给所有不单独定价的类别。已存的条目里各类依据写得不一样时为空，原来的写法放在 evidenceBy。 */
  evidence: string;
  evidenceBy: Partial<Record<PriceCategory, string>>;
}
export interface PriceRow extends RowFields {
  key: string;
  profile_id: string;
  model_id: string;
  label: string;
  profile_name: string;
  provider_name: string;
  supplier_model: string;
  /** 现在不能给这个模型定价的原因；空字符串表示可以。 */
  reason: string;
  /** 表单写不出的条目：生成文档时原样带过去，界面只读。 */
  kept: JsonRecord | null;
  /** 最新已存版本里这个模型的条目，用来判断「没改」。 */
  base: JsonRecord | null;
}

const PRICE_PATTERN = /^([0-9]{1,18})(?:\.([0-9]{1,6}))?$/;
/** 和服务端 `_price` 同一写法：整数部分去前导零，补满 6 位小数；不合法返回 null。 */
export function normalizePrice(text: string): string | null {
  const match = PRICE_PATTERN.exec(text.trim());
  return match ? `${match[1].replace(/^0+(?=[0-9])/, "")}.${(match[2] ?? "").padEnd(6, "0")}` : null;
}

export const rowKey = (profileId: string, modelId: string) => JSON.stringify([profileId, modelId]);

export function blankFields(evidence: string): RowFields {
  return {
    enabled: false,
    source_url: "",
    modes: { input: "priced", output: "priced", cache_read: "included", cache_write: "included", reasoning: "included" },
    prices: { input: "", output: "", cache_read: "", cache_write: "", reasoning: "" },
    evidence, evidenceBy: {},
  };
}
export const pickFields = (row: RowFields): RowFields => ({ enabled: row.enabled, source_url: row.source_url, modes: row.modes, prices: row.prices, evidence: row.evidence, evidenceBy: row.evidenceBy });
/** 某个类别写进文档的依据：框里写了就用框里的，没写就沿用已存的那一类原话。 */
export const evidenceFor = (row: RowFields, category: PriceCategory) => row.evidence.trim() || row.evidenceBy[category]?.trim() || "";
export const sameFields = (a: RowFields, b: RowFields) => JSON.stringify(pickFields(a)) === JSON.stringify(pickFields(b));

const ENTRY_KEYS = ["provider_name", "profile_id", "model_id", "supplier_model", "source_url", "checked_at", "effective_from", "effective_until", "billing_time_basis", "billing_time_basis_source", "pricing"];
const onlyKeys = (value: JsonRecord, allowed: readonly string[]) => Object.keys(value).every(key => allowed.includes(key));

/** 把一行已存的条目读回表单字段；表单表达不了（分时段、多余字段、别的并入关系……）就返回 null。 */
export function fieldsFromEntry(entry: JsonRecord): RowFields | null {
  if (!onlyKeys(entry, ENTRY_KEYS)) return null;
  if (typeof entry.source_url !== "string" || typeof entry.checked_at !== "string" || typeof entry.effective_from !== "string") return null;
  if (entry.effective_until != null && typeof entry.effective_until !== "string") return null;
  if (typeof entry.billing_time_basis !== "string" || typeof entry.billing_time_basis_source !== "string") return null;
  const pricing = asRecord(entry.pricing);
  if (pricing.kind !== "flat" || !onlyKeys(pricing, ["kind", "categories"])) return null;
  const categories = asRecord(pricing.categories);
  if (!onlyKeys(categories, PRICE_CATEGORIES)) return null;
  const fields = blankFields("");
  fields.enabled = true;
  fields.source_url = entry.source_url;
  const evidence: Partial<Record<PriceCategory, string>> = {};
  for (const category of PRICE_CATEGORIES) {
    const item = asRecord(categories[category]);
    if (item.status === "priced") {
      if (!onlyKeys(item, ["status", "price_cny"]) || typeof item.price_cny !== "string") return null;
      fields.modes[category] = "priced";
      fields.prices[category] = item.price_cny;
    } else if (item.status === "included" || item.status === "not_applicable") {
      if (category === "input" || category === "output") return null;
      if (typeof item.contract_evidence !== "string") return null;
      if (item.status === "included" && (!onlyKeys(item, ["status", "included_in", "contract_evidence"]) || item.included_in !== INCLUDED_IN[category])) return null;
      if (item.status === "not_applicable" && !onlyKeys(item, ["status", "contract_evidence"])) return null;
      fields.modes[category] = item.status;
      evidence[category] = item.contract_evidence;
    } else return null;
  }
  // 表单只有一个「依据」框；各类依据写得不一样时框留空，每一类沿用原话，直到管理员在框里写一句替换。
  const notes = new Set(Object.values(evidence));
  if (notes.size === 1) fields.evidence = [...notes][0];
  else if (notes.size > 1) fields.evidenceBy = evidence;
  return fields;
}

interface Times { checked_at: string; effective_from: string; effective_until: string | null; billing_time_basis: string; billing_time_basis_source: string }
const timesOf = (entry: JsonRecord): Times => ({
  checked_at: String(entry.checked_at), effective_from: String(entry.effective_from),
  effective_until: entry.effective_until == null ? null : String(entry.effective_until),
  billing_time_basis: String(entry.billing_time_basis), billing_time_basis_source: String(entry.billing_time_basis_source),
});
/**
 * 新价格的时间：生效日取当天（UTC）零点。服务端在时钟早于生效时间时拒绝生成费率，
 * 浏览器时钟偏快几分钟就会踩到；取零点永远不会落在服务端「将来」。
 */
function freshTimes(now: Date, previous: Times | null): Times {
  const checked = now.toISOString().replace(/\.[0-9]{3}Z$/, "Z");
  return {
    checked_at: checked, effective_from: `${checked.slice(0, 10)}T00:00:00Z`, effective_until: null,
    billing_time_basis: previous?.billing_time_basis ?? "request_start",
    billing_time_basis_source: previous?.billing_time_basis_source ?? BASIS_SOURCE,
  };
}

function entryFromRow(row: PriceRow, times: Times): JsonRecord {
  const categories: Record<string, JsonRecord> = {};
  for (const category of PRICE_CATEGORIES) {
    const mode = row.modes[category];
    if (mode === "priced") categories[category] = { status: "priced", price_cny: normalizePrice(row.prices[category]) ?? row.prices[category] };
    else if (mode === "included") categories[category] = { status: "included", included_in: INCLUDED_IN[category] ?? "", contract_evidence: evidenceFor(row, category) };
    else categories[category] = { status: "not_applicable", contract_evidence: evidenceFor(row, category) };
  }
  return {
    provider_name: row.provider_name, profile_id: row.profile_id, model_id: row.model_id, supplier_model: row.supplier_model,
    source_url: row.source_url.trim(), ...times, pricing: { kind: "flat", categories },
  };
}

const jsonEqual = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>; const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => key in right && jsonEqual(left[key], right[key]));
};

/**
 * 每个目录模型一行，再加文档里有、目录里已经没有的条目（只读保留）。
 * saved 是最新已存版本（判断「没改」用），draft 是要显示的文档（缺省就是 saved）。
 */
export function rowsFor(models: PricingModelOption[], saved: JsonRecord | null | undefined, draft: JsonRecord | null | undefined, defaultEvidence: string): PriceRow[] {
  const source = draft ?? saved;
  const rows: PriceRow[] = [];
  const used = new Set<string>();
  for (const model of models) {
    const key = rowKey(model.profile_id, model.model_id);
    used.add(key);
    const entry = findEntry(source, model.profile_id, model.model_id) ?? null;
    const base = findEntry(saved, model.profile_id, model.model_id) ?? null;
    const parsed = entry && !model.reason ? fieldsFromEntry(entry) : null;
    const fromBase = base ? fieldsFromEntry(base) : null;
    const fields = parsed ?? (fromBase ? { ...fromBase, enabled: false } : blankFields(defaultEvidence));
    rows.push({
      ...fields, enabled: !!entry,
      key, profile_id: model.profile_id, model_id: model.model_id,
      label: model.model_name || model.supplier_model || model.model_id, profile_name: model.profile_name,
      provider_name: model.provider_name, supplier_model: model.supplier_model, reason: model.reason,
      kept: entry && !parsed ? entry : null, base,
    });
  }
  for (const entry of documentEntries(source)) {
    const key = rowKey(String(entry.profile_id ?? ""), String(entry.model_id ?? ""));
    if (used.has(key)) continue;
    used.add(key);
    rows.push({
      ...blankFields(""), enabled: true,
      key, profile_id: String(entry.profile_id ?? ""), model_id: String(entry.model_id ?? ""),
      label: String(entry.supplier_model ?? entry.model_id ?? ""), profile_name: "",
      provider_name: String(entry.provider_name ?? ""), supplier_model: String(entry.supplier_model ?? ""),
      reason: "The catalog model is unavailable", kept: entry,
      base: findEntry(saved, String(entry.profile_id ?? ""), String(entry.model_id ?? "")) ?? null,
    });
  }
  return rows;
}

/** 表单要生成的整份价格文档；没改的行用已存的条目原样，差异里就不会冒出它。 */
export function buildDocument(rows: PriceRow[], now: Date): JsonRecord {
  const entries: JsonRecord[] = [];
  for (const row of rows) {
    if (!row.enabled) continue;
    if (row.kept) { entries.push(row.kept); continue; }
    const previous = row.base && fieldsFromEntry(row.base) ? timesOf(row.base) : null;
    const unchanged = previous && row.base && jsonEqual(entryFromRow(row, previous), row.base);
    entries.push(unchanged && row.base ? row.base : entryFromRow(row, freshTimes(now, previous)));
  }
  return { schema_version: 1, currency: "CNY", unit: "1M_tokens", entries };
}

export type RowIssue = "source_url" | "evidence" | PriceCategory;
/** 值是界面文案的键（英文原句），空对象表示这一行没问题。 */
export function rowIssues(row: PriceRow): Partial<Record<RowIssue, string>> {
  const issues: Partial<Record<RowIssue, string>> = {};
  if (!row.enabled || row.kept || row.reason) return issues;
  try {
    const url = new URL(row.source_url.trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("scheme");
  } catch { issues.source_url = "Enter the web page the prices came from, starting with http:// or https://."; }
  for (const category of PRICE_CATEGORIES) {
    if (row.modes[category] === "priced" && normalizePrice(row.prices[category]) === null) issues[category] = "Enter the price in yuan, with at most 6 decimals.";
  }
  if (PRICE_CATEGORIES.some(category => row.modes[category] !== "priced" && !evidenceFor(row, category))) issues.evidence = "Say where this comes from.";
  return issues;
}
export const hasIssues = (rows: PriceRow[]) => rows.some(row => Object.keys(rowIssues(row)).length > 0);
