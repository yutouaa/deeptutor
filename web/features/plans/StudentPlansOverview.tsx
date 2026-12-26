"use client"

import Link from "next/link"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { HAIRLINE, ROW_TITLE, TEXT_LINK } from "@/components/ui/page-kit"
import { studentDataPath } from "@/features/admin-data/model"
import { studentPlanPath } from "@/features/student-shell/invite"
import { normalizeLanguage } from "@/i18n/languages"
import { getLocale } from "@/lib/datetime"
import { cn, InlineAlert, StatusChip, type StatusTone } from "@/shared/ui"
import { formatPoints } from "./api"
import type { StudentOverviewRow, StudentPlanState, StudentPlanSummary } from "./student-plan-state"

type Tone = Exclude<StatusTone, "info">

const BAR_CLASS: Record<Tone, string> = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  neutral: "bg-muted-foreground",
}

const STATE_CHIP: Record<StudentPlanState, { label: string; tone: Tone }> = {
  none: { label: "No plan yet", tone: "danger" },
  expired: { label: "Plan expired", tone: "danger" },
  exhausted: { label: "Points used up", tone: "danger" },
  expiring: { label: "Expires soon", tone: "warning" },
  week_exhausted: { label: "Weekly allowance used up", tone: "warning" },
  low: { label: "Running low", tone: "warning" },
  active: { label: "Plan in use", tone: "success" },
}

/** 没有套餐或已过期的去「开通」，点数或时间快用完的去「加点或续费」，正常的看详情。 */
function planLinkLabel(state: StudentPlanState | undefined): string {
  if (!state || state === "none" || state === "expired") return "Set up a plan"
  return state === "active" ? "Plan details" : "Add points or renew"
}

/** 总览里最要紧的几件事：待核对的扣点、被自动停用的计量器。没有就明说「没有要处理的」。 */
export function AttentionPanel({
  pending,
  meters,
  unreadable,
}: {
  /** 待核对的扣点条数；读取失败为 null。 */
  pending: number | null
  /** 被自动停用的计量器数；读取失败为 null。 */
  meters: number | null
  unreadable: boolean
}) {
  const { t } = useTranslation()
  const items: Array<{ key: string; text: string; href: string; action: string }> = []
  if (pending) {
    items.push({
      key: "pending",
      text: t(
        pending === 1
          ? "1 point deduction is waiting to be reconciled."
          : "{{count}} point deductions are waiting to be reconciled.",
        { count: pending },
      ),
      href: "/admin/plans?tab=pending",
      action: t("Go and check"),
    })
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
    })
  }

  if (items.length === 0 && !unreadable) {
    return (
      <InlineAlert tone="success" className="mb-4">
        {t("No point deductions are waiting and no meters are switched off.")}
      </InlineAlert>
    )
  }
  return (
    <section aria-label={t("Needs your attention")} className="mb-4 space-y-2">
      {items.map((item) => (
        <InlineAlert
          key={item.key}
          tone="warning"
          role="alert"
          action={
            <Link href={item.href} className="font-medium underline">
              {item.action}
            </Link>
          }
        >
          {item.text}
        </InlineAlert>
      ))}
      {unreadable && (
        <InlineAlert tone="info">
          {t("Pending reconciliations and meters could not be read just now.")}
        </InlineAlert>
      )}
    </section>
  )
}

/** 套餐名、档位和到期日，一行字。 */
function PlanAndExpiry({ summary }: { summary: StudentPlanSummary }) {
  const { t, i18n } = useTranslation()
  const locale = getLocale(normalizeLanguage(i18n.language))
  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }),
    [locale],
  )
  const date = (value: string | null) => (value ? dateFormat.format(new Date(value)) : "—")
  return (
    <p className="text-[13px] leading-relaxed text-[var(--muted-foreground)]">
      {summary.planName ?? "—"}
      {summary.level !== null && ` · ${t("Plan level")} ${summary.level}`}
      {summary.expiresAt && (
        <>
          {" · "}
          <span className="whitespace-nowrap">
            {t("Expires {{date}}", { date: date(summary.expiresAt) })}
          </span>
        </>
      )}
      {summary.state !== "expired" && summary.daysLeft !== null && (
        <span className="whitespace-nowrap">
          {" "}
          (
          {summary.daysLeft === 0
            ? t("Expires today")
            : t(summary.daysLeft === 1 ? "1 day left" : "{{count}} days left", {
                count: summary.daysLeft,
              })}
          )
        </span>
      )}
    </p>
  )
}

/** 剩多少点：一条杠，下面是总的和这周的。过期的套餐没有剩余可言，不画。 */
function PointsLeft({ summary }: { summary: StudentPlanSummary }) {
  const { t, i18n } = useTranslation()
  const locale = getLocale(normalizeLanguage(i18n.language))
  const points = (units: string | null | undefined) => formatPoints(units, locale)
  const { tone } = STATE_CHIP[summary.state]
  const percent = summary.remainingPercent
  if (summary.state === "expired") return null
  return (
    <div className="space-y-1.5 text-[13px]">
      {percent !== null && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className={`h-full rounded-full ${BAR_CLASS[tone]}`}
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
      <p className="tabular-nums">
        {t("{{remaining}} of {{total}} points left", {
          remaining: points(summary.remainingUnits),
          total: points(summary.issuedUnits),
        })}
        {summary.weekRemainingUnits !== null && summary.weekLimitUnits !== null && (
          <span className="block text-xs text-[var(--muted-foreground)]">
            {t("This week {{remaining}} of {{limit}}", {
              remaining: points(summary.weekRemainingUnits),
              limit: points(summary.weekLimitUnits),
            })}
          </span>
        )}
      </p>
    </div>
  )
}

/** 套餐名、到期和剩余点数。单个学生的数据页用；没开通过套餐时不要用。 */
export function StudentPlanFigures({ summary }: { summary: StudentPlanSummary }) {
  return (
    <div className="space-y-2">
      <PlanAndExpiry summary={summary} />
      <PointsLeft summary={summary} />
    </div>
  )
}

/** 套餐状态的小标签：停用的账号、没读到套餐的也有各自的一句。 */
export function StudentPlanChip({
  summary,
  disabled,
}: {
  summary: StudentPlanSummary | null
  disabled: boolean
}) {
  const { t } = useTranslation()
  const chip = disabled
    ? { label: "Account disabled", tone: "neutral" as Tone }
    : summary
      ? STATE_CHIP[summary.state]
      : { label: "Plan status unavailable", tone: "neutral" as Tone }
  return (
    <StatusChip tone={chip.tone} className="shrink-0">
      {t(chip.label)}
    </StatusChip>
  )
}

/**
 * 每位学生一行：左边名字、状态和套餐，中间剩多少点，右边是下一步。手机上中间那块落到下面。
 * 行和别的后台页一样用细线隔开。
 */
export function StudentPlanList({ rows }: { rows: StudentOverviewRow[] }) {
  const { t } = useTranslation()

  return (
    <ul>
      {rows.map((row) => {
        const summary = row.summary
        const plan = !row.disabled && summary && summary.state !== "none" ? summary : null
        return (
          <li
            key={row.id}
            className={cn(
              HAIRLINE,
              "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 py-3.5 first:border-t-0 md:grid-cols-[minmax(0,1fr)_minmax(0,17rem)_7rem] md:gap-x-8",
              row.disabled && "opacity-70",
            )}
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link
                  href={studentDataPath(row.id)}
                  className={cn(
                    ROW_TITLE,
                    "inline-flex min-w-0 items-center hover:underline [@media(hover:none)]:-my-2.5 [@media(hover:none)]:min-h-11 [@media(hover:none)]:min-w-11",
                  )}
                >
                  <span className="truncate">{row.username}</span>
                </Link>
                <StudentPlanChip summary={summary} disabled={row.disabled} />
              </div>
              {plan ? (
                <div className="mt-1">
                  <PlanAndExpiry summary={plan} />
                </div>
              ) : null}
            </div>
            {!row.disabled && (
              <Link
                href={studentPlanPath(row.id)}
                className={cn(
                  TEXT_LINK,
                  "self-start justify-self-end md:col-start-3 md:row-start-1 md:self-center",
                )}
              >
                {t(planLinkLabel(summary?.state))}
              </Link>
            )}
            {plan ? (
              <div className="col-span-2 min-w-0 md:col-span-1 md:col-start-2 md:row-start-1">
                <PointsLeft summary={plan} />
              </div>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
