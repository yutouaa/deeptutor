"use client";

import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { HAIRLINE, META_TEXT, MoreDetails, SECTION_FRAME, SECTION_SURFACE, TABLE_HEAD } from "@/components/ui/page-kit";
import { intlLocale } from "@/features/student-shell/quota-copy";
import { cn } from "@/shared/ui";
import type { UsageNumbers } from "./api";
import { CHART_COLOR, DailyBars, dayLabel } from "./DailyBars";
import { costOf, metricText, type Metric } from "./model";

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
  const count = (read: (row: Row) => number | null) => (row: Row) => metricText("count", read(row), locale, t("Unknown cost"));
  const columns: { label: string; text: (row: Row) => string }[] = metrics.flatMap((metric) => {
    if (metric.key === "tokens") {
      return [
        { label: t("Input tokens"), text: count((row) => row.input_tokens) },
        { label: t("Output tokens"), text: count((row) => row.output_tokens) },
      ];
    }
    if (metric.key === "cost") {
      return [{ label: t(metric.label), text: (row: Row) => metricText("money", costOf(row), locale, t("Unknown cost")) }];
    }
    const column = { label: t(metric.label), text: count(metric.read) };
    return metric.key === "questions" ? [column, { label: t("Not answered"), text: count((row) => row.failed) }] : [column];
  });
  return (
    <div className="max-h-80 overflow-auto">
      <table className="w-full whitespace-nowrap text-right text-[12.5px] tabular-nums text-[var(--foreground)]">
        <caption className="sr-only">{t("Daily numbers")}</caption>
        <thead className={cn("sticky top-0", SECTION_SURFACE)}>
          <tr className={TABLE_HEAD}>
            <th scope="col" className="py-2 pr-4 text-left">{t("Date")}</th>
            {columns.map((column) => (
              <th key={column.label} scope="col" className="py-2 pl-4">{column.label}</th>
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
 * 排法照官方的「练习统计」（`components/learning/practice/PracticeInsights.tsx`），框和字号同别的卡片。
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
    <section aria-label={t("Daily trend")} className={cn(SECTION_FRAME, "mb-4 overflow-hidden")}>
      <div
        role="group"
        aria-label={t("What to look at")}
        className={cn("grid grid-cols-3 border-b border-[color-mix(in_srgb,var(--border)_50%,transparent)] px-1 pt-2 sm:px-3", metrics.length > 3 && "sm:grid-cols-5")}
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
              <span className="mt-1 block truncate text-[20px] font-semibold leading-7 tabular-nums tracking-tight">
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
      <div className={cn(HAIRLINE, "px-4 py-3 md:px-5")}>
        <div className={cn(META_TEXT, "grid gap-1")}>{children}</div>
        <MoreDetails label={t("View daily data")}>
          <DailyTable daily={daily} metrics={metrics} />
        </MoreDetails>
      </div>
    </section>
  );
}
