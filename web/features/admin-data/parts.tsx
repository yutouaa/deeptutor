"use client";

import { useState, type ReactNode } from "react";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { RangeButtons } from "@/components/admin/RangeButtons";
import { pageActionClass } from "@/components/layout/FeaturePage";
import { SettingSection } from "@/components/settings/shared";
import { modeLabel } from "@/features/admin-experience/model";
import { intlLocale } from "@/features/student-shell/quota-copy";
import { META_TEXT } from "@/features/wechat/ui";
import { cn, InlineAlert, Skeleton } from "@/shared/ui";
import type { ModeCount, UsageNumbers, UsageShare } from "./api";
import { CHART_COLOR, dayLabel } from "./DailyBars";
import { costOf, countText, moneyText, PERIODS, tokenText } from "./model";

/* 总览和单个学生两页共用的几块。 */

/** 页头按钮：手机和平板上够手指点。 */
export const HEADER_BUTTON = cn(pageActionClass("secondary"), "min-h-11 sm:[@media(hover:hover)]:min-h-9");

export function RefreshButton({ loading, onClick }: { loading: boolean; onClick: () => void }) {
  const { t } = useTranslation();
  const Icon = loading ? Loader2 : RefreshCw;
  return (
    <button type="button" onClick={onClick} disabled={loading} aria-busy={loading || undefined} className={HEADER_BUTTON}>
      <Icon aria-hidden className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
      {t("Refresh")}
    </button>
  );
}

export function ExportButton({ download, onFailed }: { download: () => Promise<void>; onFailed: (failed: boolean) => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    onFailed(false);
    try {
      await download();
    } catch {
      onFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const Icon = busy ? Loader2 : Download;
  return (
    <button type="button" onClick={() => void run()} disabled={busy} aria-busy={busy || undefined} className={HEADER_BUTTON}>
      <Icon aria-hidden className={cn("h-3.5 w-3.5", busy && "animate-spin")} />
      {t("Export to Excel")}
    </button>
  );
}

/** 时间段按钮，右边写清楚是哪天到哪天（写的是屏幕上这份数的日期，不是刚点的）。 */
export function PeriodPicker({
  days,
  onChoose,
  shown,
}: {
  days: number;
  onChoose: (days: number) => void;
  shown: { start_date: string; end_date: string } | null;
}) {
  const { t, i18n } = useTranslation();
  const locale = intlLocale(i18n.language);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      <RangeButtons
        options={PERIODS.map((period) => ({ value: period, label: t("Last {{count}} days", { count: period }) }))}
        value={days}
        onChoose={onChoose}
      />
      {shown ? (
        <p className={cn(META_TEXT, "tabular-nums")}>
          {t("{{from}} to {{to}}, Beijing time", {
            from: dayLabel(shown.start_date, locale),
            to: dayLabel(shown.end_date, locale),
          })}
        </p>
      ) : null}
    </div>
  );
}

/** 没读到时的一条提示：屏幕上还留着上次的数就说清楚那是上次的。 */
export function LoadFailure({ stale, onRetry }: { stale: boolean; onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <InlineAlert
      tone="danger"
      className="mb-4"
      action={
        <button type="button" onClick={onRetry} className="font-medium underline [@media(hover:none)]:-my-3 [@media(hover:none)]:min-h-11">
          {t("Retry")}
        </button>
      }
    >
      {stale
        ? t("The numbers could not be refreshed. What you see is from the last time.")
        : t("The numbers could not be loaded. Try again in a moment.")}
    </InlineAlert>
  );
}

/** 第一次读取时占住和真内容差不多高的地方。 */
export function DataSkeleton() {
  const { t } = useTranslation();
  return (
    <div role="status" className="grid gap-4">
      <Skeleton className="h-[356px] rounded-2xl" />
      <Skeleton className="h-52 rounded-xl" />
      <Skeleton className="h-80 rounded-xl" />
      <span className="sr-only">{t("Loading…")}</span>
    </div>
  );
}

/** 走势图下面的口径说明；有没算进去的就说有几次，不让人以为是 0。 */
export function UsageNotes({ total, days }: { total: UsageNumbers; days: number }) {
  const { t, i18n } = useTranslation();
  const count = (value: number) => countText(value, intlLocale(i18n.language));
  const { cost_unknown: cost, tokens_unknown: tokens } = total;
  // 多半是同一批调用（换家时放弃的、答到一半断的），那就只说一句。
  const missing =
    cost === tokens
      ? [cost > 0 ? t("The final usage of {{n}} calls was never reported, so their tokens and cost are not included.", { n: count(cost) }) : ""]
      : [
          cost > 0 ? t("The cost of {{n}} calls is not known, so it is not included.", { n: count(cost) }) : "",
          tokens > 0 ? t("The final usage of {{n}} calls was never reported, so their tokens are not included.", { n: count(tokens) }) : "",
        ];
  return (
    <>
      <p>
        {t(
          "“Before” is the {{days}} days before this period, counted up to the same time of day. Tokens and cost also include calls the app makes by itself, such as titles and suggestions.",
          { days },
        )}
      </p>
      <p>{t("Cost is worked out from the plan's prices. It is not the relay's bill.")}</p>
      {missing.filter(Boolean).map((line) => (
        <p key={line} className="text-amber-700 dark:text-amber-400">{line}</p>
      ))}
    </>
  );
}

function ShareRow({ label, value, share, note }: { label: string; value: string; share: number; note?: string }) {
  return (
    <li>
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="min-w-0 break-words text-[var(--foreground)]">{label}</span>
        <span className="shrink-0 font-medium tabular-nums text-[var(--foreground)]">{value}</span>
      </div>
      <div aria-hidden className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full" style={{ width: `${share * 100}%`, background: CHART_COLOR }} />
      </div>
      {note ? <p className={cn(META_TEXT, "mt-1 tabular-nums")}>{note}</p> : null}
    </li>
  );
}

function ShareColumn({ title, empty, children }: { title: string; empty: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="min-w-0">
      <h3 className="mb-2.5 text-[12.5px] font-medium text-[var(--muted-foreground)]">{title}</h3>
      {empty ? <p className={META_TEXT}>{t("Nothing in this period")}</p> : <ul className="grid gap-3.5">{children}</ul>}
    </div>
  );
}

/** 用在哪儿：按提问方式、模型、中转站拆开。条的长短是占全部的多少。 */
export function UsageBreakdown({
  modes,
  models,
  relays,
}: {
  modes: readonly ModeCount[];
  models: readonly UsageShare[];
  relays: readonly UsageShare[];
}) {
  const { t, i18n } = useTranslation();
  const locale = intlLocale(i18n.language);
  const asked = modes.reduce((sum, mode) => sum + mode.questions, 0);
  const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);
  const spending = (rows: readonly UsageShare[]) => {
    const spent = rows.reduce((sum, row) => sum + (costOf(row) ?? 0), 0);
    return rows.map((row) => {
      const cost = costOf(row);
      const notes = [
        t("{{n}} calls", { n: countText(row.calls, locale) }),
        row.input_tokens === null || row.output_tokens === null
          ? t("tokens not known")
          : t("in {{input}}, out {{output}}", {
              input: tokenText(row.input_tokens, locale),
              output: tokenText(row.output_tokens, locale),
            }),
        row.cost_unknown > 0 ? t("cost of {{n}} not known", { n: countText(row.cost_unknown, locale) }) : "",
      ].filter(Boolean);
      return (
        <ShareRow
          key={row.key}
          label={row.label}
          value={cost === null ? t("Unknown cost") : moneyText(cost, locale)}
          share={share(cost ?? 0, spent)}
          note={notes.join(" · ")}
        />
      );
    });
  };
  return (
    <SettingSection
      title={t("Where it went")}
      description={t("Questions by how they were asked, and cost and tokens by model and relay.")}
    >
      <div className="grid gap-x-6 gap-y-6 pb-4 pt-3 sm:grid-cols-3 xl:gap-x-8">
        <ShareColumn title={t("How they asked")} empty={asked === 0}>
          {modes.map((mode) => (
            <ShareRow
              key={mode.mode}
              label={t(modeLabel(mode.mode))}
              value={t("{{n}} times", { n: countText(mode.questions, locale) })}
              share={share(mode.questions, asked)}
            />
          ))}
        </ShareColumn>
        <ShareColumn title={t("Model")} empty={models.length === 0}>{spending(models)}</ShareColumn>
        <ShareColumn title={t("Relay")} empty={relays.length === 0}>{spending(relays)}</ShareColumn>
      </div>
    </SettingSection>
  );
}
