import type { TFunction } from "i18next";

import type { ParentDay, ParentPeriod, ParentQuota } from "./api";

/** 家长页上的日期一律按北京时间，和后端、微信里的简报一致。 */
const TIME_ZONE = "Asia/Shanghai";

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
});

function localParts(iso: string | null | undefined): LocalParts | null {
  if (!iso) return null;
  const moment = new Date(iso);
  if (Number.isNaN(moment.getTime())) return null;
  const found: Record<string, number> = {};
  for (const part of PARTS.formatToParts(moment)) {
    if (part.type !== "literal") found[part.type] = Number(part.value);
  }
  return {
    year: found.year,
    month: found.month,
    day: found.day,
    hour: found.hour,
    minute: found.minute,
  };
}

function clock(parts: LocalParts): string {
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

function dayNumber(parts: Pick<LocalParts, "year" | "month" | "day">): number {
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / 86_400_000);
}

/** 「12月14日」。 */
export function monthDay(date: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  return match ? `${Number(match[2])}月${Number(match[3])}日` : "";
}

/** 一个时间点的「12月14日」（北京时间）；时间不对返回空串。 */
export function monthDayOf(iso: string | null | undefined): string {
  const parts = localParts(iso);
  return parts ? `${parts.month}月${parts.day}日` : "";
}

/** 最近一次提问：今天和昨天用「今天 20:15」，更早的写日期；没有提问过说「还没有」。 */
export function lastAskedText(
  lastAskedAt: string | null,
  generatedAt: string,
  t: TFunction,
): string {
  const last = localParts(lastAskedAt);
  if (!last) return t("No questions yet");
  const now = localParts(generatedAt);
  const time = clock(last);
  if (now) {
    const gap = dayNumber(now) - dayNumber(last);
    if (gap === 0) return t("Today {{time}}", { time });
    if (gap === 1) return t("Yesterday {{time}}", { time });
  }
  return `${last.month}月${last.day}日 ${time}`;
}

/** 「2 天 · 3 次」。 */
export function periodText(period: ParentPeriod, t: TFunction): string {
  return t("{{days}} days · {{questions}} questions", {
    days: period.days,
    questions: period.questions,
  });
}

export interface ChartBar {
  date: string;
  questions: number;
  /** 柱子占图高的百分比；没有提问的日子是 0。 */
  heightPercent: number;
  /** 柱子下面的日号。 */
  dayLabel: string;
  isToday: boolean;
}

/** 有提问的柱子至少这么高，免得 1 次在最忙的一天旁边看不见。 */
const MIN_BAR_PERCENT = 6;
const MAX_BAR_PERCENT = 100;

export function chartBars(daily: readonly ParentDay[]): ChartBar[] {
  const busiest = Math.max(1, ...daily.map((day) => day.questions));
  return daily.map((day, index) => ({
    date: day.date,
    questions: day.questions,
    heightPercent:
      day.questions <= 0
        ? 0
        : Math.max(MIN_BAR_PERCENT, Math.round((day.questions / busiest) * MAX_BAR_PERCENT)),
    dayLabel: String(Number(day.date.slice(8, 10))),
    isToday: index === daily.length - 1,
  }));
}

/** 给读屏用的整张图的一句话。 */
export function chartSummary(bars: readonly ChartBar[], t: TFunction): string {
  const total = bars.reduce((sum, bar) => sum + bar.questions, 0);
  const active = bars.filter((bar) => bar.questions > 0).length;
  return t("Questions per day over the last {{count}} days: {{total}} in total, on {{active}} days", {
    count: bars.length,
    total,
    active,
  });
}

export type QuotaTone = "ok" | "warn" | "stop";

export interface QuotaView {
  tone: QuotaTone;
  headline: string;
  /** 标题 + 值，一行一条；没有的就不列。 */
  rows: { title: string; value: string }[];
}

function percent(value: number | null, t: TFunction): string | null {
  return value === null ? null : t("{{percent}}% left", { percent: value });
}

/** 额度只说百分比和日期，从不说点数；状态怎么分和学生自己看到的一致。 */
export function quotaView(quota: ParentQuota | null, t: TFunction): QuotaView {
  if (!quota || quota.state === "none") {
    return { tone: "warn", headline: t("No plan has been set up yet."), rows: [] };
  }
  const rows: QuotaView["rows"] = [];
  if (quota.plan_name) rows.push({ title: t("Plan name"), value: quota.plan_name });
  const week = percent(quota.week_percent, t);
  if (week) rows.push({ title: t("This week's quota"), value: week });
  const total = percent(quota.total_percent, t);
  if (total) rows.push({ title: t("Whole plan"), value: total });
  const reset = monthDayOf(quota.reset_at);
  if (reset) rows.push({ title: t("Weekly quota refreshes on"), value: reset });
  const expires = monthDayOf(quota.expires_at);
  if (expires) rows.push({ title: t("Plan valid until"), value: expires });

  switch (quota.state) {
    case "expired":
      return { tone: "stop", headline: t("The plan has expired."), rows };
    case "total_exhausted":
      return { tone: "stop", headline: t("The whole plan has been used up."), rows };
    case "week_exhausted":
      return {
        tone: "stop",
        headline: reset
          ? t("This week's quota is used up. It refreshes on {{date}}.", { date: reset })
          : t("This week's quota is used up."),
        rows,
      };
    case "held":
      return {
        tone: "warn",
        headline: t("An answer is still being settled. Check again in a while."),
        rows,
      };
    case "tight":
      return { tone: "warn", headline: t("The quota is running low."), rows };
    default:
      return { tone: "ok", headline: t("There is plenty of quota left."), rows };
  }
}

/** 页面标题里的名字后面接的话。 */
export function pageTitle(name: string, t: TFunction): string {
  return t("{{name}}'s study record", { name });
}
