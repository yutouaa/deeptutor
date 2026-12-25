"use client";

import Link from "next/link";
import { useMemo } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { studentDataPath } from "@/features/admin-data/model";
import { studentPlanPath } from "@/features/student-shell/invite";
import { normalizeLanguage } from "@/i18n/languages";
import { getLocale } from "@/lib/datetime";
import { formatPoints } from "./api";
import type { StudentOverviewRow, StudentPlanState, StudentPlanSummary } from "./student-plan-state";

type Tone = "ok" | "warn" | "bad" | "muted";

const TONE_CLASS: Record<Tone, string> = {
  ok: "bg-[var(--success-surface)] text-[var(--success-foreground)]",
  warn: "bg-[var(--warning-surface)] text-[var(--warning-foreground)]",
  bad: "bg-[var(--destructive)]/10 text-[var(--destructive)]",
  muted: "bg-[var(--muted)] text-[var(--muted-foreground)]",
};
const BAR_CLASS: Record<Tone, string> = {
  ok: "bg-[var(--success)]",
  warn: "bg-[var(--warning)]",
  bad: "bg-[var(--destructive)]",
  muted: "bg-[var(--muted-foreground)]",
};

const STATE_CHIP: Record<StudentPlanState, { label: string; tone: Tone }> = {
  none: { label: "No plan yet", tone: "bad" },
  expired: { label: "Plan expired", tone: "bad" },
  exhausted: { label: "Points used up", tone: "bad" },
  expiring: { label: "Expires soon", tone: "warn" },
  week_exhausted: { label: "Weekly allowance used up", tone: "warn" },
  low: { label: "Running low", tone: "warn" },
  active: { label: "Plan in use", tone: "ok" },
};

/** 没有套餐或已过期的去「开通」，点数或时间快用完的去「加点或续费」，正常的看详情。 */
function planLinkLabel(state: StudentPlanState | undefined): string {
  if (!state || state === "none" || state === "expired") return "Set up a plan";
  return state === "active" ? "Plan details" : "Add points or renew";
}

/** 总览里最要紧的几件事：待核对的扣点、被自动停用的计量器。没有就明说「没有要处理的」。 */
export function AttentionPanel({
  pending,
  meters,
  unreadable,
}: {
  /** 待核对的扣点条数；读取失败为 null。 */
  pending: number | null;
  /** 被自动停用的计量器数；读取失败为 null。 */
  meters: number | null;
  unreadable: boolean;
}) {
  const { t } = useTranslation();
  const items: Array<{ key: string; text: string; href: string; action: string }> = [];
  if (pending) {
    items.push({
      key: "pending",
      text: t(pending === 1 ? "1 point deduction is waiting to be reconciled." : "{{count}} point deductions are waiting to be reconciled.", { count: pending }),
      href: "/admin/plans?tab=pending",
      action: t("Go and check"),
    });
  }
  if (meters) {
    items.push({
      key: "meters",
      text: t(
        meters === 1
          ? "1 meter was switched off automatically. Students cannot use the model behind it until it is restored."
          : "{{count}} meters were switched off automatically. Students cannot use the models behind them until they are restored.",
        { count: meters },
      ),
      href: "/admin/plans?tab=meters",
      action: t("Go and restore"),
    });
  }

  if (items.length === 0 && !unreadable) {
    return (
      <p className="flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-sm text-[var(--muted-foreground)]" role="status">
        <CheckCircle2 size={16} className="shrink-0 text-[var(--success)]" />
        {t("No point deductions are waiting and no meters are switched off.")}
      </p>
    );
  }
  return (
    <section aria-label={t("Needs your attention")} className="space-y-2">
      {items.map((item) => (
        <div key={item.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl border border-[var(--warning)]/40 bg-[var(--warning-surface)] px-4 py-3 text-sm text-[var(--warning-foreground)]" role="alert">
          <span className="flex min-w-0 flex-1 basis-60 items-start gap-2">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>{item.text}</span>
          </span>
          <Link href={item.href} className="shrink-0 font-medium underline">{item.action}</Link>
        </div>
      ))}
      {unreadable && (
        <p className="rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-sm text-[var(--muted-foreground)]" role="status">
          {t("Pending reconciliations and meters could not be read just now.")}
        </p>
      )}
    </section>
  );
}

/** 套餐名、到期和剩余点数。总览的学生卡和单个学生的数据页共用；没开通过套餐时不要用。 */
export function StudentPlanFigures({ summary }: { summary: StudentPlanSummary }) {
  const { t, i18n } = useTranslation();
  const locale = getLocale(normalizeLanguage(i18n.language));
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }), [locale]);
  const date = (value: string | null) => (value ? dateFormat.format(new Date(value)) : "—");
  const points = (units: string | null | undefined) => formatPoints(units, locale);
  const { tone } = STATE_CHIP[summary.state];
  const percent = summary.remainingPercent;
  return (
    <div className="space-y-2 text-sm">
      <p className="text-[var(--muted-foreground)]">
        {summary.planName ?? "—"}
        {summary.level !== null && ` · ${t("Plan level")} ${summary.level}`}
        {summary.expiresAt && (
          <>
            {" · "}
            <span className="whitespace-nowrap">{t("Expires {{date}}", { date: date(summary.expiresAt) })}</span>
          </>
        )}
        {summary.state !== "expired" && summary.daysLeft !== null && (
          <span className="whitespace-nowrap">
            {" "}
            ({summary.daysLeft === 0 ? t("Expires today") : t(summary.daysLeft === 1 ? "1 day left" : "{{count}} days left", { count: summary.daysLeft })})
          </span>
        )}
      </p>
      {summary.state !== "expired" && (
        <>
          {percent !== null && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--muted)]" aria-hidden>
              <div className={`h-full rounded-full ${BAR_CLASS[tone]}`} style={{ width: `${percent}%` }} />
            </div>
          )}
          <p className="tabular-nums">
            {t("{{remaining}} of {{total}} points left", { remaining: points(summary.remainingUnits), total: points(summary.issuedUnits) })}
            {summary.weekRemainingUnits !== null && summary.weekLimitUnits !== null && (
              <span className="block text-xs text-[var(--muted-foreground)]">
                {t("This week {{remaining}} of {{limit}}", { remaining: points(summary.weekRemainingUnits), limit: points(summary.weekLimitUnits) })}
              </span>
            )}
          </p>
        </>
      )}
    </div>
  );
}

/** 套餐状态的小标签：停用的账号、没读到套餐的也有各自的一句。 */
export function StudentPlanChip({ summary, disabled }: { summary: StudentPlanSummary | null; disabled: boolean }) {
  const { t } = useTranslation();
  const chip = disabled
    ? { label: "Account disabled", tone: "muted" as Tone }
    : summary
      ? STATE_CHIP[summary.state]
      : { label: "Plan status unavailable", tone: "muted" as Tone };
  return (
    <span className={`inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${TONE_CLASS[chip.tone]}`}>{t(chip.label)}</span>
  );
}

/** 每位学生一张卡：账号状态、套餐、到期、剩余点数。手机上一列，宽屏两列。 */
export function StudentPlanList({ rows }: { rows: StudentOverviewRow[] }) {
  const { t } = useTranslation();

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {rows.map((row) => {
        const summary = row.summary;
        return (
          <li key={row.id} className={`rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 ${row.disabled ? "opacity-70" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link
                href={studentDataPath(row.id)}
                className="inline-flex min-w-0 items-center font-medium hover:underline [@media(hover:none)]:-my-2.5 [@media(hover:none)]:min-h-11 [@media(hover:none)]:min-w-11"
              >
                <span className="truncate">{row.username}</span>
              </Link>
              <StudentPlanChip summary={summary} disabled={row.disabled} />
            </div>

            {!row.disabled && summary && summary.state !== "none" && (
              <div className="mt-3">
                <StudentPlanFigures summary={summary} />
              </div>
            )}

            {!row.disabled && (
              <Link href={studentPlanPath(row.id)} className="mt-3 inline-flex items-center text-sm font-medium text-[var(--primary)] hover:underline [@media(hover:none)]:-mb-3 [@media(hover:none)]:mt-0 [@media(hover:none)]:min-h-11 [@media(hover:none)]:min-w-11">
                {t(planLinkLabel(summary?.state))}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
