"use client";

import Link from "next/link";
import { useCallback, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SettingSection, SettingsPageHeader } from "@/components/settings/shared";
import { ExperienceNumbersRow, TroubledQuestions } from "@/features/admin-experience/parts";
import { summarizeStudentPlan } from "@/features/plans/student-plan-state";
import { StudentPlanChip, StudentPlanFigures } from "@/features/plans/StudentPlansOverview";
import type { PlanSnapshot } from "@/features/plans/types";
import { gradeLabel } from "@/features/student-shell/grades";
import { studentPlanPath } from "@/features/student-shell/invite";
import { intlLocale } from "@/features/student-shell/quota-copy";
import { botStateText, formatWhen } from "@/features/wechat/copy";
import { HAIRLINE, META_TEXT } from "@/features/wechat/ui";
import type { WechatBot } from "@/lib/wechat-api";
import { ApiError } from "@/shared/api/errors";
import { cn, InlineAlert } from "@/shared/ui";
import { fetchStudentData, type StudentData } from "./api";
import { countText, dataOverviewPath, daysQuiet, USAGE_METRICS } from "./model";
import { DataSkeleton, LoadFailure, PeriodPicker, RefreshButton, UsageBreakdown, UsageNotes } from "./parts";
import { RecentCalls } from "./RecentCalls";
import { TrendCard } from "./TrendCard";
import { usePeriod, useReport } from "./use-report";

const LINK =
  "inline-flex items-center text-[12.5px] font-medium text-[var(--primary)] hover:underline [@media(hover:none)]:min-h-11";

/** 一行：左边是什么，右边是多少。 */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={cn(HAIRLINE, "flex items-baseline justify-between gap-4 py-2.5 first:border-t-0")}>
      <dt className="text-[13px] text-[var(--muted-foreground)]">{label}</dt>
      <dd className="min-w-0 text-right text-[13.5px] font-medium tabular-nums text-[var(--foreground)]">{children}</dd>
    </div>
  );
}

function PlanSection({ data }: { data: StudentData }) {
  const { t } = useTranslation();
  const summary = summarizeStudentPlan(data.plan as unknown as PlanSnapshot);
  return (
    <SettingSection title={t("Plan now")}>
      <div className="grid justify-items-start gap-3 pb-3.5 pt-2">
        <StudentPlanChip summary={summary} disabled={data.student.disabled} />
        {summary.state !== "none" ? (
          <div className="w-full">
            <StudentPlanFigures summary={summary} />
          </div>
        ) : null}
        <Link href={studentPlanPath(data.student.account_id)} className={LINK}>
          {t("Manage the plan")}
        </Link>
      </div>
    </SettingSection>
  );
}

function WaitSection({ data }: { data: StudentData }) {
  const { t } = useTranslation();
  const { experience } = data;
  return (
    <SettingSection title={t("How the answers went")} description={t("From sending a question to the first word, retries included.")}>
      <div className="grid gap-2.5 pb-3.5 pt-2">
        {experience.questions > 0 ? (
          <ExperienceNumbersRow numbers={experience} />
        ) : (
          <p className={META_TEXT}>{t("No questions in this period")}</p>
        )}
        {experience.unreadable ? (
          <p className="text-[12px] leading-5 text-amber-700 dark:text-amber-400">
            {t("This student's call records could not be read, so waits and cache hits are missing.")}
          </p>
        ) : null}
        <TroubledQuestions student={experience} />
      </div>
    </SettingSection>
  );
}

function StudySection({ data }: { data: StudentData }) {
  const { t, i18n } = useTranslation();
  const { study } = data;
  const count = (value: number) => countText(value, intlLocale(i18n.language));
  return (
    <SettingSection title={t("Practice in this period")}>
      {study ? (
        <dl className="pb-1.5">
          <Fact label={t("Practice questions done")}>{count(study.answered)}</Fact>
          <Fact label={t("Right on the first try")}>{count(study.first_try)}</Fact>
          <Fact label={t("Full solutions read in “Solve a problem”")}>{count(study.full_solutions)}</Fact>
        </dl>
      ) : (
        <p className="py-3 text-[13px] text-[var(--muted-foreground)]">{t("This student's practice records could not be read.")}</p>
      )}
    </SettingSection>
  );
}

function AccountSection({ data }: { data: StudentData }) {
  const { t, i18n } = useTranslation();
  const { student, wechat } = data;
  const unreadable = t("Could not be read");
  const parents = wechat
    ? [
        wechat.parents ? t("{{n}} connected", { n: wechat.parents }) : "",
        wechat.parents_waiting ? t("{{n}} not finished", { n: wechat.parents_waiting }) : "",
      ].filter(Boolean)
    : [];
  return (
    <SettingSection title={t("Account and family")}>
      <dl className="pb-1.5">
        <Fact label={t("Grade")}>{gradeLabel(student.grade) || t("Not set")}</Fact>
        <Fact label={t("Joined")}>{formatWhen(student.created_at, i18n.language) || "—"}</Fact>
        <Fact label={t("Initial password")}>{data.must_change_password ? t("Not changed yet") : t("Already changed")}</Fact>
        <Fact label={t("Parent link")}>
          {data.parent_link === null ? unreadable : data.parent_link ? t("On") : t("Off")}
        </Fact>
        <Fact label={t("Student's WeChat")}>
          {!wechat
            ? unreadable
            : wechat.student
              ? botStateText(t, { role: "student", state: wechat.student as WechatBot["state"] })
              : t("Not connected")}
        </Fact>
        <Fact label={t("Parents' WeChat")}>{!wechat ? unreadable : parents.join(" · ") || t("Not connected")}</Fact>
      </dl>
    </SettingSection>
  );
}

/** 名字下面的一句：年级、什么时候注册、最近一次提问。 */
function useStudentLine(data: StudentData | null): string {
  const { t, i18n } = useTranslation();
  if (!data) return "";
  const { student } = data;
  const quiet = daysQuiet(student.last_asked_at, data.generated_at);
  return [
    gradeLabel(student.grade),
    student.last_asked_at
      ? t("Last asked {{time}}", { time: formatWhen(student.last_asked_at, i18n.language) })
      : t("Never asked"),
    quiet !== null && quiet >= 2 ? t("{{n}} days ago", { n: quiet }) : "",
    t("active on {{n}} of {{days}} days", { n: student.active_days, days: data.days }),
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * 管理员页：一个学生的全部情况。用量走势、套餐、等待、做题、账号和家长连接、每一次调用。
 * 只有次数、用量和钱，看不到问了什么。
 */
export function StudentDataPage({ accountId }: { accountId: string }) {
  const { t } = useTranslation();
  const [days, setDays] = usePeriod();
  const read = useCallback((period: number) => fetchStudentData(accountId, period), [accountId]);
  const { data, error, loading, refresh } = useReport(read, days);
  const line = useStudentLine(data);
  const missing = error instanceof ApiError && error.status === 404;

  return (
    <div>
      <Link
        href={dataOverviewPath(days)}
        className="mb-2 inline-flex items-center gap-1.5 text-[12.5px] text-[var(--muted-foreground)] hover:text-[var(--foreground)] [@media(hover:none)]:-mt-2 [@media(hover:none)]:mb-0 [@media(hover:none)]:min-h-11"
      >
        <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
        {t("Data overview")}
      </Link>
      <SettingsPageHeader
        title={data?.student.username ?? t("Student")}
        description={line || undefined}
        actions={
          <>
            <Link href="/admin/users" className={cn(LINK, "px-1")}>{t("Manage students")}</Link>
            <RefreshButton loading={loading} onClick={refresh} />
          </>
        }
      />
      {missing ? (
        <InlineAlert tone="info">{t("There is no such student. The account may have been deleted.")}</InlineAlert>
      ) : (
        <>
          <PeriodPicker days={days} onChoose={setDays} shown={data} />
          {error ? <LoadFailure stale={data !== null} onRetry={refresh} /> : null}
          {!data && loading ? <DataSkeleton /> : null}
          {data ? (
            <div className={cn("transition-opacity", (loading || Boolean(error)) && "opacity-60")} aria-busy={loading || undefined}>
              {data.student.disabled ? (
                <InlineAlert tone="warning" className="mb-4">{t("This account is disabled, so the student cannot sign in.")}</InlineAlert>
              ) : null}
              <TrendCard metrics={USAGE_METRICS} total={data.student} previous={data.previous} daily={data.daily} initial="questions">
                <UsageNotes total={data.student} days={data.days} />
              </TrendCard>
              <div className="grid gap-x-4 md:grid-cols-2">
                <PlanSection data={data} />
                <WaitSection data={data} />
                <StudySection data={data} />
                <AccountSection data={data} />
              </div>
              <UsageBreakdown modes={data.modes} models={data.models} relays={data.relays} />
              <RecentCalls key={`${data.days}:${data.start_date}`} accountId={accountId} since={data.start_date} until={data.generated_at} />
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
