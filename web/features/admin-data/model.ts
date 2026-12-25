import type { DataOverview, OverviewNumbers, StudentRow, UsageNumbers } from "./api";

/** 能选的几个时间段（天）；第一个是默认的。 */
export const PERIODS = [7, 30, 90] as const;

export function periodFrom(value: string | null): number {
  return PERIODS.find((days) => String(days) === value) ?? PERIODS[0];
}

const withPeriod = (path: string, days?: number) => (days && days !== PERIODS[0] ? `${path}?days=${days}` : path);

/** 数据总览，停在刚才看的那个时间段。 */
export const dataOverviewPath = (days?: number) => withPeriod("/admin/data", days);

/** 一个学生的全部情况。后台别处点学生的名字都来这里。 */
export const studentDataPath = (accountId: string, days?: number) =>
  withPeriod(`/admin/data/${encodeURIComponent(accountId)}`, days);

/* ---------- 数字怎么写 ---------- */

const formats = new Map<string, Intl.NumberFormat>();
function numberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}:${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, options);
    formats.set(key, format);
  }
  return format;
}

export const countText = (value: number, locale: string) => numberFormat(locale, {}).format(value);

/** Token 动辄几十万：一万以上写成「12.3万」，精确的数在每日明细和导出的表里。 */
export const tokenText = (value: number, locale: string) =>
  value < 10_000
    ? countText(value, locale)
    : numberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(value);

/** 一般留两位小数；不到 0.1 的写两位有效数字，不写成 0.00，免得看着像没花。 */
function smallText(value: number, locale: string, whole = false): string {
  if (value === 0) return "0";
  const options =
    value < 0.1
      ? { maximumSignificantDigits: 2 }
      : { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 };
  return numberFormat(locale, options).format(value);
}

export const moneyText = (value: number, locale: string) => `¥${smallText(value, locale)}`;

/** 点数（服务端给的是百万分之一点的整数字符串）。精确到小数第六位的在套餐页和导出的表里。 */
export const pointsText = (units: string, locale: string) => smallText(Number(units) / 1_000_000, locale, true);

/** 服务端的费用是字符串；空表示未知，不能当成 0。 */
export const costOf = (numbers: { cost_cny: string | null }): number | null =>
  numbers.cost_cny === null ? null : Number(numbers.cost_cny);

/** 输入加输出；空表示一次都没读到最终用量，同样不能当成 0。 */
export const tokensOf = (numbers: { input_tokens: number | null; output_tokens: number | null }): number | null =>
  numbers.input_tokens === null || numbers.output_tokens === null ? null : numbers.input_tokens + numbers.output_tokens;

/* ---------- 走势里能看的几项 ---------- */

export type MetricKind = "count" | "tokens" | "money";

export interface Metric<Row> {
  key: string;
  /** 英文原文，也是翻译的键。 */
  label: string;
  kind: MetricKind;
  /** 空表示不知道。 */
  read: (row: Row) => number | null;
}

export const USAGE_METRICS: readonly Metric<UsageNumbers>[] = [
  { key: "questions", label: "Questions asked", kind: "count", read: (row) => row.questions },
  { key: "tokens", label: "Tokens", kind: "tokens", read: tokensOf },
  { key: "cost", label: "Cost", kind: "money", read: costOf },
];

export const OVERVIEW_METRICS: readonly Metric<OverviewNumbers>[] = [
  { key: "new", label: "New students", kind: "count", read: (row) => row.new_students },
  { key: "active", label: "Active students", kind: "count", read: (row) => row.active_students },
  ...USAGE_METRICS,
];

export function metricText(kind: MetricKind, value: number | null, locale: string, unknown: string): string {
  if (value === null) return unknown;
  if (kind === "money") return moneyText(value, locale);
  return kind === "tokens" ? tokenText(value, locale) : countText(value, locale);
}

/** 图的纵轴顶到哪儿：不小于最大值的一个整数（1、2、4、5、10 乘十的几次方）。 */
export function axisTop(maximum: number, kind: MetricKind): number {
  if (maximum <= 0) return 1;
  const unit = 10 ** Math.floor(Math.log10(maximum));
  const top = ([1, 2, 4, 5, 10].find((step) => step * unit >= maximum * (1 - 1e-9)) ?? 10) * unit;
  return kind === "money" ? top : Math.max(1, Math.round(top));
}

/* ---------- 学生名单 ---------- */

const DAY_MS = 86_400_000;
/** 北京时间的第几天。 */
const beijingDay = (value: string) => Math.floor((Date.parse(value) + 8 * 3_600_000) / DAY_MS);

/** 距最近一次提问过了几天（按北京时间的日期数）；从没提过问是 null。 */
export function daysQuiet(lastAskedAt: string | null, now: string): number | null {
  return lastAskedAt ? Math.max(0, beijingDay(now) - beijingDay(lastAskedAt)) : null;
}

export const SORTS = [
  { key: "questions", label: "Most questions" },
  { key: "cost", label: "Highest cost" },
  { key: "tokens", label: "Most tokens" },
  { key: "quiet", label: "Longest since last question" },
  { key: "newest", label: "Newest accounts" },
] as const;
export type SortKey = (typeof SORTS)[number]["key"];

const time = (value: string | null) => (value ? Date.parse(value) || 0 : 0);

const WEIGHT: Record<SortKey, (row: StudentRow) => number> = {
  questions: (row) => row.questions,
  cost: (row) => costOf(row) ?? 0,
  tokens: (row) => tokensOf(row) ?? 0,
  // 从没提过问的排在最前。
  quiet: (row) => -time(row.last_asked_at),
  newest: (row) => time(row.created_at),
};

export function arrangeRows(rows: DataOverview["rows"], sort: SortKey, search: string): StudentRow[] {
  const wanted = search.trim().toLocaleLowerCase();
  return rows
    .filter((row) => row.username.toLocaleLowerCase().includes(wanted))
    .sort((a, b) => WEIGHT[sort](b) - WEIGHT[sort](a) || a.username.localeCompare(b.username));
}
