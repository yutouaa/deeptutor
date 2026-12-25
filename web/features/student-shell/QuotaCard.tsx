"use client";

import { createContext, useContext, type MouseEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { usePlanAdmission } from "@/features/plans/MyPlanSection";
import Tooltip from "@/shared/ui/Tooltip";
import { quotaView, type QuotaState } from "./quota";
import { formatQuotaDate, quotaBadge, quotaMessage } from "./quota-copy";

type Plan = ReturnType<typeof usePlanAdmission>;

const QuotaContext = createContext<Plan>({
  allowed: false,
  snapshot: null,
  checking: true,
  failed: false,
  reload: async () => undefined,
});

/**
 * 额度读一次，窄条和卡片共用。单独包一层，是为了每 15 秒刷新时只重画这两块：
 * 放在侧栏里读的话，几百条历史记录也跟着重画，慢的平板上正在出字的回答会顿一下。
 */
export function QuotaProvider({ children }: { children: ReactNode }) {
  return <QuotaContext value={usePlanAdmission()}>{children}</QuotaContext>;
}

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

/** 说不出百分比、或者已经问不了的时候，窄条上写「额度」两个字，不写数字。 */
const NO_NUMBER: ReadonlySet<QuotaState> = new Set(["expired", "none", "held"]);

/**
 * 窄条上的额度：剩得最少的那一项（总额度或本周）写成百分比，下面一条细杠。
 * 点开是完整的侧栏，两项额度和到期日在那里。
 */
export function QuotaMini({ onOpen }: { onOpen: (event: MouseEvent) => void }) {
  const { t } = useTranslation();
  const view = quotaView(useContext(QuotaContext).snapshot);
  // 位置先留着：额度读到之前它下面的头像不能动。
  if (!view) return <div aria-hidden className="h-11 w-[52px] shrink-0" />;

  const rows = [
    { label: t("Total quota"), percent: view.totalPercent },
    { label: t("This week"), percent: view.weekPercent },
  ].filter((row): row is { label: string; percent: number } => row.percent !== null);
  const lowest = NO_NUMBER.has(view.state)
    ? null
    : rows.reduce<(typeof rows)[number] | null>(
        (least, row) => (least === null || row.percent < least.percent ? row : least),
        null,
      );
  const words = lowest
    ? `${lowest.label} ${t("{{percent}}% left", { percent: lowest.percent })}`
    : `${t("Quota")} ${quotaBadge(view.state, t)}`;
  return (
    <Tooltip label={words} side="right">
      <button
        type="button"
        onClick={onOpen}
        aria-label={words}
        data-testid="quota-mini"
        className="flex h-11 w-[52px] shrink-0 flex-col items-center justify-center gap-1.5 rounded-lg text-[11px] leading-none text-[var(--foreground)] transition-colors hover:bg-background/60 active:bg-background/60"
      >
        {lowest ? (
          <>
            <span className="font-medium tabular-nums">{lowest.percent}%</span>
            <span aria-hidden className="h-1.5 w-8 overflow-hidden rounded-full bg-border/60">
              <span
                className={`block h-full rounded-full transition-[width] duration-300 ${barTone(lowest.percent, view.state)}`}
                style={{ width: `${lowest.percent}%` }}
              />
            </span>
          </>
        ) : (
          <span className={`rounded-full px-2 py-1 font-medium ${BADGE_TONE[view.state]}`}>
            {t("Quota")}
          </span>
        )}
      </button>
    </Tooltip>
  );
}

/**
 * The student's plan at a glance: how much is left of the whole plan and of this
 * week, and when it ends. Percentages and dates only; points and tokens are the
 * administrator's business.
 */
export function QuotaCard() {
  const { t, i18n } = useTranslation();
  const { snapshot, checking, failed, reload } = useContext(QuotaContext);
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
      {/* 平板横过来（或窗口很矮）时两条并排，省下的一行给历史记录。 */}
      <div className="space-y-2.5 md:[@media(max-height:780px)]:grid md:[@media(max-height:780px)]:grid-cols-2 md:[@media(max-height:780px)]:gap-3 md:[@media(max-height:780px)]:space-y-0">
        <Meter label={t("Total quota")} percent={view.totalPercent} state={view.state} />
        <Meter label={t("This week")} percent={view.weekPercent} state={view.state} />
      </div>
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
