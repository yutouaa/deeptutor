"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { intlLocale } from "@/features/student-shell/quota-copy";
import { HAIRLINE, META_TEXT } from "@/features/wechat/ui";
import { cn } from "@/shared/ui";
import type { UsageNumbers } from "./api";
import { CHART_COLOR, DailyBars, dayLabel } from "./DailyBars";
import { costOf, countText, metricText, moneyText, type Metric } from "./model";

/** 每日明细表里的列：除了走势里能看的几项，还有没答成的次数和输入、输出两种 Token。 */
function DailyTable<Row extends UsageNumbers>({
  daily,
  metrics,
}: {
  daily: readonly (Row & { date: string })[];
  metrics: readonly Metric<Row>[];
}) {
  const { t, i18n } = useTranslation();
  const locale = intlLocale(i18n.language);
  const count = (read: (row: Row) => number) => (row: Row) => countText(read(row), locale);
  const columns: { label: string; text: (row: Row) => string }[] = metrics.flatMap((metric) => {
    if (metric.key === "tokens") {
      return [
        { label: t("Input tokens"), text: count((row) => row.input_tokens) },
        { label: t("Output tokens"), text: count((row) => row.output_tokens) },
      ];
    }
    if (metric.key === "cost") {
      const text = (row: Row) => {
        const cost = costOf(row);
        return cost === null ? t("Unknown cost") : moneyText(cost, locale);
      };
      return [{ label: t(metric.label), text }];
    }
    const column = { label: t(metric.label), text: count((row) => metric.read(row) ?? 0) };
    return metric.key === "questions" ? [column, { label: t("Not answered"), text: count((row) => row.failed) }] : [column];
  });
  return (
    <div className="max-h-80 overflow-auto">
      <table className="w-full whitespace-nowrap text-right text-[12.5px] tabular-nums text-[var(--foreground)]">
        <caption className="sr-only">{t("Daily numbers")}</caption>
        <thead className="sticky top-0 bg-[var(--card)] text-[var(--muted-foreground)]">
          <tr>
            <th scope="col" className="py-2 pr-4 text-left font-medium">{t("Date")}</th>
            {columns.map((column) => (
              <th key={column.label} scope="col" className="py-2 pl-4 font-medium">{column.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {/* 最近的在上面。 */}
          {[...daily].reverse().map((row) => (
            <tr key={row.date} className={HAIRLINE}>
              <th scope="row" className="py-2 pr-4 text-left font-normal">{dayLabel(row.date, locale, true)}</th>
              {columns.map((column) => (
                <td key={column.label} className="py-2 pl-4">{column.text(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * 走势：上面一排是这段时间的总数和上一期的数，点哪一项，下面就画哪一项每天的柱子。
 * 样子照官方的「练习统计」（`components/learning/practice/PracticeInsights.tsx`）。
 */
export function TrendCard<Row extends UsageNumbers>({
  metrics,
  total,
  previous,
  daily,
  initial,
  children,
}: {
  metrics: readonly Metric<Row>[];
  total: Row;
  previous: Row;
  daily: readonly (Row & { date: string })[];
  /** 先看哪一项。 */
  initial: string;
  /** 图下面的说明。 */
  children?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const locale = intlLocale(i18n.language);
  const [chosen, setChosen] = useState(initial);
  const metric = metrics.find((item) => item.key === chosen) ?? metrics[0];
  const unknown = t("Unknown cost");

  return (
    <section aria-label={t("Daily trend")} className="mb-4 overflow-hidden rounded-2xl border border-border bg-card">
      <div
        role="group"
        aria-label={t("What to look at")}
        className={cn("grid grid-cols-3 border-b border-border px-1 pt-2 sm:px-3", metrics.length > 3 && "sm:grid-cols-5")}
      >
        {metrics.map((item) => {
          const active = item.key === metric.key;
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={active}
              onClick={() => setChosen(item.key)}
              className={cn(
                "relative min-w-0 rounded-lg px-2 pb-3 pt-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] sm:px-3",
                active ? "text-[var(--foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
              )}
            >
              <span className="block text-[12px]">{t(item.label)}</span>
              <span className="mt-1 block truncate text-lg font-semibold tabular-nums tracking-tight sm:text-2xl">
                {metricText(item.kind, item.read(total), locale, unknown)}
              </span>
              <span className="mt-0.5 block text-[12px] tabular-nums text-[var(--muted-foreground)]">
                {t("Before: {{value}}", { value: metricText(item.kind, item.read(previous), locale, unknown) })}
              </span>
              {active ? (
                <span aria-hidden className="absolute inset-x-2 bottom-0 h-0.5 rounded-t" style={{ background: CHART_COLOR }} />
              ) : null}
            </button>
          );
        })}
      </div>
      <div className="px-3 pb-2 pt-4 sm:px-5">
        <DailyBars
          days={daily.map((row) => ({ date: row.date, value: metric.read(row) }))}
          kind={metric.kind}
          label={t(metric.label)}
        />
      </div>
      <div className="border-t border-border px-4 py-3 sm:px-5">
        <div className={cn(META_TEXT, "grid gap-1")}>{children}</div>
        <details className="group">
          <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 text-[12.5px] font-medium text-[var(--foreground)] sm:[@media(hover:hover)]:min-h-8 [&::-webkit-details-marker]:hidden">
            {t("View daily data")}
            <ChevronDown aria-hidden className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
          </summary>
          <DailyTable daily={daily} metrics={metrics} />
        </details>
      </div>
    </section>
  );
}
