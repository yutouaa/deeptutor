"use client";

import { useCallback, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SettingSection } from "@/components/settings/shared";
import { fetchUsageAttempts } from "@/features/plans/api";
import { statusLabel, statusTone } from "@/features/plans/attempt-status";
import type { UsageAttempt } from "@/features/plans/types";
import { intlLocale } from "@/features/student-shell/quota-copy";
import { formatWhen } from "@/features/wechat/copy";
import { META_TEXT } from "@/features/wechat/ui";
import { Button, cn, Skeleton, StatusChip } from "@/shared/ui";
import { countText, moneyText, pointsText } from "./model";
import { useReport } from "./use-report";

const PAGE = 20;
const CELL = "min-w-0 tabular-nums md:py-2.5 md:pl-3 md:text-right md:align-top";
/** 行和行之间不画线（手机上一张张小卡之间才画），鼠标移上去整行垫一层浅底色。 */
const ROW =
  "transition-colors max-md:border-t max-md:border-[color-mix(in_srgb,var(--border)_50%,transparent)] md:hover:bg-muted/50 md:[&>*:first-child]:rounded-l-lg md:[&>*:first-child]:pl-2.5 md:[&>*:last-child]:rounded-r-lg md:[&>*:last-child]:pr-2.5";
const SMALL = "block text-[12px] leading-5 text-[var(--muted-foreground)]";

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <td className={CELL}>
      <span aria-hidden className={cn(SMALL, "md:hidden")}>{label}</span>
      {children}
    </td>
  );
}

function CallRow({ call }: { call: UsageAttempt }) {
  const { t, i18n } = useTranslation();
  const locale = intlLocale(i18n.language);
  const tokens = (value: number | null) => (value === null ? "—" : countText(value, locale));
  return (
    <tr className={cn(ROW, "text-[13px] text-[var(--foreground)] max-md:grid max-md:grid-cols-4 max-md:gap-x-3 max-md:gap-y-1.5 max-md:py-3")}>
      <th scope="row" className="min-w-0 text-left font-normal tabular-nums max-md:col-span-4 md:py-2.5 md:align-top">
        {formatWhen(call.created_at, i18n.language)}
      </th>
      <td className="min-w-0 break-words max-md:col-span-2 md:py-2.5 md:pl-3 md:align-top">
        {call.model_name}
        <span className={SMALL}>{call.relay_name}</span>
      </td>
      <td className="max-md:col-span-2 max-md:text-right md:py-2.5 md:pl-3 md:align-top">
        {/* 绝大多数都是正常结算的，只写字；要留意的那几条才有颜色。 */}
        {call.status === "settled" ? (
          <span className="text-[var(--muted-foreground)]">{t(statusLabel.settled)}</span>
        ) : (
          <StatusChip tone={statusTone[call.status]}>{t(statusLabel[call.status])}</StatusChip>
        )}
        {call.waived ? <span className={SMALL}>{t("Switched to another relay; the student was not charged")}</span> : null}
        {call.manual_action ? <span className={SMALL}>{t("Resolved manually")}</span> : null}
      </td>
      <Cell label={t("Input tokens")}>{tokens(call.input_tokens)}</Cell>
      <Cell label={t("Output tokens")}>{tokens(call.output_tokens)}</Cell>
      <Cell label={t("Points consumed")}>{pointsText(call.consumed_units, locale)}</Cell>
      <Cell label={t("Cost")}>
        {call.cost_cny === null ? t("Unknown cost") : moneyText(Number(call.cost_cny), locale)}
      </Cell>
    </tr>
  );
}

/** 这段时间里的每一次模型调用，最近的在前，一页 20 条。 */
export function RecentCalls({
  accountId,
  since,
  until,
}: {
  accountId: string;
  /** 北京时间的日期，从这天零点算起。 */
  since: string;
  /** 页面上那份数是什么时候算的：只列到这一刻，次数才对得上。 */
  until: string;
}) {
  const { t } = useTranslation();
  const [offset, setOffset] = useState(0);
  // 借用 useReport 的「旧的留着、慢的不覆盖」：这里换的不是天数，是翻到第几条。
  const read = useCallback(
    async (from: number) => {
      const page = await fetchUsageAttempts({
        account_id: accountId,
        since: new Date(`${since}T00:00:00+08:00`).toISOString(),
        until,
        offset: from,
        limit: PAGE,
      });
      return { ...page, from };
    },
    [accountId, since, until],
  );
  const { data, error, loading, refresh } = useReport(read, offset);
  // 翻页没读成时表里还是原来那一页：页码写表里真正的那一页，再按一次就是重试。
  const turnTo = (from: number) => (from === offset ? refresh() : setOffset(from));
  const columns = ["Input tokens", "Output tokens", "Points consumed", "Cost"];

  return (
    <SettingSection
      title={t("Every model call")}
      description={t("Newest first. One question can take several calls: the answer, a title, suggestions, or a second relay.")}
    >
      {error && !data ? (
        <p className="flex flex-wrap items-center gap-x-3 py-3 text-[13px] text-[var(--destructive)]" role="alert">
          {t("The calls could not be loaded.")}
          <button type="button" onClick={refresh} className="min-h-11 font-medium underline sm:[@media(hover:hover)]:min-h-8">{t("Retry")}</button>
        </p>
      ) : null}
      {!data && loading ? <Skeleton className="my-3 h-72 rounded-xl" /> : null}
      {data && data.total === 0 ? <p className={cn(META_TEXT, "py-4")}>{t("Nothing in this period")}</p> : null}
      {data && data.total > 0 ? (
        <div className={cn("transition-opacity", loading && "opacity-60")} aria-busy={loading || undefined}>
          <table className="w-full max-md:block md:-mx-2.5 md:w-[calc(100%+1.25rem)]">
            <caption className="sr-only">{t("Every model call")}</caption>
            <thead className="max-md:sr-only">
              <tr className="whitespace-nowrap text-[12px] text-[var(--muted-foreground)]">
                <th scope="col" className="py-2 pl-2.5 text-left font-medium">{t("Time")}</th>
                <th scope="col" className="py-2 pl-3 text-left font-medium">{t("Model")}</th>
                <th scope="col" className="py-2 pl-3 text-left font-medium">{t("Status")}</th>
                {columns.map((column) => (
                  <th key={column} scope="col" className="py-2 pl-3 text-right font-medium last:pr-2.5">{t(column)}</th>
                ))}
              </tr>
            </thead>
            <tbody className="max-md:block">
              {data.items.map((call) => (
                <CallRow key={call.attempt_id} call={call} />
              ))}
            </tbody>
          </table>
          {data.total > PAGE ? (
            <div className={cn("flex items-center gap-3 py-3 text-[12.5px] text-[var(--muted-foreground)]")}>
              <Button size="sm" variant="secondary" disabled={loading || data.from === 0} onClick={() => turnTo(Math.max(0, data.from - PAGE))}>
                {t("Previous page")}
              </Button>
              <span className="tabular-nums">{`${data.from + 1}–${Math.min(data.from + PAGE, data.total)} / ${data.total}`}</span>
              <Button size="sm" variant="secondary" disabled={loading || data.from + PAGE >= data.total} onClick={() => turnTo(data.from + PAGE)}>
                {t("Next page")}
              </Button>
              {error ? <span role="alert" className="text-[var(--destructive)]">{t("The calls could not be loaded.")}</span> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </SettingSection>
  );
}
