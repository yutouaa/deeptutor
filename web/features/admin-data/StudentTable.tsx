"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { inputClass, META_TEXT, ROW_TITLE, selectClass, SettingSection, TABLE_HEAD, TABLE_ROW } from "@/components/ui/page-kit";
import { gradeLabel } from "@/features/student-shell/grades";
import { intlLocale } from "@/features/student-shell/quota-copy";
import { formatWhen } from "@/features/wechat/copy";
import { cn } from "@/shared/ui";
import type { DataOverview, StudentRow, UsageNumbers } from "./api";
import { arrangeRows, costOf, countText, daysQuiet, metricText, moneyText, pointsText, SORTS, studentDataPath, tokensOf, tokenText, type SortKey } from "./model";

/**
 * 768 起是表格；再窄（手机、iPad mini 竖着拿）每行变成一小块，数字三个一排，各自带名字。
 */
const ROW = cn(
  TABLE_ROW,
  "max-md:grid max-md:grid-cols-3 max-md:gap-x-3 max-md:gap-y-2 max-md:py-3.5",
);
const NUMBER = "tabular-nums md:py-2.5 md:pl-3 md:text-right md:align-top";
/** 没答成的到了一成才标红：每行都红，反而看不出该看谁。 */
const MANY_FAILED = 0.1;
const FIELD =
  "min-h-11 text-[16px] max-sm:flex-1 max-sm:basis-32 sm:[@media(hover:hover)]:min-h-9 sm:[@media(hover:hover)]:text-[13px]";
const SMALL = cn(META_TEXT, "block font-normal");

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <td className={cn(NUMBER, "min-w-0")}>
      <span aria-hidden className={cn(SMALL, "md:hidden")}>{label}</span>
      {children}
    </td>
  );
}

function UsageCells({ numbers, activeDays }: { numbers: UsageNumbers; activeDays: number | null }) {
  const { t, i18n } = useTranslation();
  const locale = intlLocale(i18n.language);
  const cost = costOf(numbers);
  const tokens = tokensOf(numbers);
  return (
    <>
      <Cell label={t("Questions asked")}>
        {countText(numbers.questions, locale)}
        {numbers.failed > 0 ? (
          <span className={cn(SMALL, numbers.failed / numbers.questions >= MANY_FAILED && "text-destructive")}>
            {t("{{n}} not answered", { n: countText(numbers.failed, locale) })}
          </span>
        ) : null}
      </Cell>
      <Cell label={t("Days active")}>{activeDays === null ? "—" : countText(activeDays, locale)}</Cell>
      <Cell label={t("Tokens")}>
        {metricText("tokens", tokens, locale, t("Unknown cost"))}
        {tokens ? (
          <span className={cn(SMALL, "max-md:hidden")}>
            {t("in {{input}}, out {{output}}", {
              input: tokenText(numbers.input_tokens ?? 0, locale),
              output: tokenText(numbers.output_tokens ?? 0, locale),
            })}
          </span>
        ) : null}
        {/* 多半和费用未知的是同一批调用，那就只在费用下面说一次。 */}
        {tokens !== null && numbers.tokens_unknown > 0 && numbers.tokens_unknown !== numbers.cost_unknown ? (
          <span className={SMALL}>{t("{{n}} not known", { n: countText(numbers.tokens_unknown, locale) })}</span>
        ) : null}
      </Cell>
      <Cell label={t("Points consumed")}>{pointsText(numbers.consumed_units, locale)}</Cell>
      <Cell label={t("Cost")}>
        {cost === null ? t("Unknown cost") : moneyText(cost, locale)}
        {cost !== null && numbers.cost_unknown > 0 ? (
          <span className={SMALL}>{t("{{n}} not known", { n: countText(numbers.cost_unknown, locale) })}</span>
        ) : null}
      </Cell>
    </>
  );
}

function StudentLine({ row, days, now }: { row: StudentRow; days: number; now: string }) {
  const { t, i18n } = useTranslation();
  const quiet = daysQuiet(row.last_asked_at, now);
  const about = [gradeLabel(row.grade), row.disabled ? t("Account disabled") : ""].filter(Boolean);
  return (
    <tr data-testid="data-row" className={cn(ROW, row.disabled && "opacity-60")}>
      <th scope="row" className="min-w-0 text-left font-normal max-md:col-span-2 md:py-2.5 md:align-top">
        <Link
          href={studentDataPath(row.account_id, days)}
          className={cn(
            ROW_TITLE,
            "inline-flex max-w-full items-center hover:underline [overflow-wrap:anywhere] [@media(hover:none)]:-my-2.5 [@media(hover:none)]:min-h-11 [@media(hover:none)]:min-w-11",
          )}
        >
          {row.username}
        </Link>
        {about.length > 0 ? <span className={SMALL}>{about.join(" · ")}</span> : null}
      </th>
      <UsageCells numbers={row} activeDays={row.active_days} />
      {/* 手机上「最近提问」画在名字右边：谁好几天没来，扫一眼就看得到。先后仍和表头一致，读屏才对得上。 */}
      <td
        className={cn(
          NUMBER,
          "max-md:col-start-3 max-md:row-start-1 max-md:text-right md:whitespace-nowrap",
        )}
      >
        <span title={formatWhen(row.last_asked_at, i18n.language) || undefined}>
          <LastAsked quiet={quiet} />
        </span>
      </td>
    </tr>
  );
}

function LastAsked({ quiet }: { quiet: number | null }) {
  const { t } = useTranslation();
  if (quiet === null) return <>{t("Never asked")}</>;
  if (quiet === 0) return <>{t("Today")}</>;
  return <>{quiet === 1 ? t("Yesterday") : t("{{n}} days ago", { n: quiet })}</>;
}

/** 每位学生一行，点名字看他的全部情况。可以按名字找，也可以换排法。 */
export function StudentTable({ report }: { report: DataOverview }) {
  const { t } = useTranslation();
  const accounts =
    report.disabled > 0
      ? t("{{n}} accounts now, {{disabled}} of them disabled.", { n: report.students, disabled: report.disabled })
      : t("{{n}} accounts now.", { n: report.students });
  const [sort, setSort] = useState<SortKey>("questions");
  const [search, setSearch] = useState("");
  const rows = useMemo(() => arrangeRows(report.rows, sort, search), [report.rows, sort, search]);
  const columns = ["Questions asked", "Days active", "Tokens", "Points consumed", "Cost", "Last question"];
  return (
    <SettingSection title={t("Each student")} description={t("{{accounts}} Tap a name to see everything about that student.", { accounts })}>
      {report.rows.length === 0 && !report.removed ? (
        <p className="py-4 text-[13px] text-[var(--muted-foreground)]">{t("No student users yet")}</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 py-3">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("Search users")}
              aria-label={t("Search users")}
              className={cn(inputClass, FIELD, "sm:w-52")}
            />
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as SortKey)}
              aria-label={t("Sort by")}
              className={cn(selectClass, FIELD, "sm:w-44")}
            >
              {SORTS.map((item) => (
                <option key={item.key} value={item.key}>{t(item.label)}</option>
              ))}
            </select>
          </div>
          <table className="mb-2 w-full max-md:block">
            <caption className="sr-only">{t("Each student")}</caption>
            <thead className="max-md:sr-only">
              <tr className={TABLE_HEAD}>
                <th scope="col" className="py-2 text-left">{t("Student")}</th>
                {columns.map((column) => (
                  <th key={column} scope="col" className="py-2 pl-3 text-right">{t(column)}</th>
                ))}
              </tr>
            </thead>
            <tbody className="max-md:block">
              {rows.map((row) => (
                <StudentLine key={row.account_id} row={row} days={report.days} now={report.generated_at} />
              ))}
              {report.removed && !search.trim() ? (
                <tr data-testid="data-row-removed" className={ROW}>
                  <th scope="row" className="text-left font-normal max-md:col-span-3 md:py-2.5 md:align-top">
                    <span className={cn(ROW_TITLE, "text-[var(--muted-foreground)]")}>{t("Deleted accounts")}</span>
                  </th>
                  <UsageCells numbers={report.removed} activeDays={null} />
                  <td className={cn(NUMBER, "max-md:hidden")}>—</td>
                </tr>
              ) : null}
            </tbody>
          </table>
          {rows.length === 0 && search.trim() ? (
            <p className={cn(META_TEXT, "py-4")}>{t("No student with that name")}</p>
          ) : null}
        </>
      )}
    </SettingSection>
  );
}
