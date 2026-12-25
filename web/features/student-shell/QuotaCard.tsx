"use client";

import { useTranslation } from "react-i18next";
import { usePlanAdmission } from "@/features/plans/MyPlanSection";
import { quotaView, type QuotaState } from "./quota";
import { formatQuotaDate, quotaBadge, quotaMessage } from "./quota-copy";

const BADGE_TONE: Record<QuotaState, string> = {
  ok: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
  tight: "bg-amber-400/20 text-amber-700 dark:text-amber-300",
  week_exhausted: "bg-red-500/12 text-red-600 dark:text-red-400",
  total_exhausted: "bg-red-500/12 text-red-600 dark:text-red-400",
  expired: "bg-red-500/12 text-red-600 dark:text-red-400",
  none: "bg-[var(--muted)] text-[var(--muted-foreground)]",
  held: "bg-[var(--muted)] text-[var(--muted-foreground)]",
};

function barTone(percent: number | null, state: QuotaState): string {
  if (state === "tight" && percent !== null && percent < 20) return "bg-amber-400";
  if (percent === 0) return "bg-red-500";
  return "bg-emerald-500";
}

function Meter({
  label,
  percent,
  state,
}: {
  label: string;
  percent: number | null;
  state: QuotaState;
}) {
  const { t } = useTranslation();
  if (percent === null) return null;
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-[var(--muted-foreground)]">{label}</span>
        <span className="tabular-nums font-medium text-[var(--foreground)]">
          {t("{{percent}}% left", { percent })}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 overflow-hidden rounded-full bg-border/60"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${barTone(percent, state)}`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

/**
 * The student's plan at a glance: how much is left of the whole plan and of this
 * week, and when it ends. Percentages and dates only; points and tokens are the
 * administrator's business.
 */
export function QuotaCard() {
  const { t, i18n } = useTranslation();
  const { snapshot, checking, failed, reload } = usePlanAdmission();
  const view = quotaView(snapshot);

  if (!view) {
    return (
      <div
        className="rounded-xl border border-border/60 bg-background/50 p-3 text-[12.5px]"
        aria-busy={checking}
      >
        <p className="font-medium text-[var(--foreground)]">{t("Quota")}</p>
        {failed ? (
          <div role="alert" className="mt-1.5 space-y-1.5 text-[var(--muted-foreground)]">
            <p>{t("Quota information is temporarily unavailable.")}</p>
            <button
              type="button"
              onClick={() => void reload()}
              className="underline underline-offset-2 hover:text-[var(--foreground)]"
            >
              {t("Retry")}
            </button>
          </div>
        ) : (
          // 和加载好的卡片一样高：两条额度各一行字一条杠，再加一行到期日。
          <div className="mt-2.5 space-y-2.5" aria-hidden="true">
            {[0, 1].map((row) => (
              <div key={row} className="animate-pulse">
                <div className="mb-1 flex h-[1.5em] items-center">
                  <div className="h-2.5 w-2/5 rounded bg-foreground/10" />
                </div>
                <div className="h-1.5 rounded-full bg-border/60" />
              </div>
            ))}
            <div className="flex h-[1.5em] animate-pulse items-center">
              <div className="h-2.5 w-1/2 rounded bg-foreground/10" />
            </div>
          </div>
        )}
      </div>
    );
  }

  const message = quotaMessage(view, t, i18n.language);
  const expires = formatQuotaDate(view.expiresAt, i18n.language);
  return (
    <div className="space-y-2.5 rounded-xl border border-border/60 bg-background/50 p-3 text-[12.5px]">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate font-medium text-[var(--foreground)]">
          {view.planName ?? t("Quota")}
        </p>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${BADGE_TONE[view.state]}`}
        >
          {quotaBadge(view.state, t)}
        </span>
      </div>
      <Meter label={t("Total quota")} percent={view.totalPercent} state={view.state} />
      <Meter label={t("This week")} percent={view.weekPercent} state={view.state} />
      {expires ? (
        <p className="text-[var(--muted-foreground)]">{t("Expires on {{date}}", { date: expires })}</p>
      ) : null}
      {message ? (
        <p role="status" className="leading-relaxed text-[var(--foreground)]">
          {message}
        </p>
      ) : null}
    </div>
  );
}
