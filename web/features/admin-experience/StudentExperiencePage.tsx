"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Loader2, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { pageActionClass } from "@/components/layout/FeaturePage";
import { SettingSection, SettingsPageHeader } from "@/components/settings/shared";
import { formatWhen } from "@/features/wechat/copy";
import { HAIRLINE, META_TEXT, ROW_TITLE, StatusLabel } from "@/features/wechat/ui";
import { cn, InlineAlert } from "@/shared/ui";
import { fetchExperience, type ExperienceNumbers, type ExperienceReport, type StudentExperience } from "./api";
import { modeLabel, percentText, PERIODS, troubleText, verdict, waitText } from "./model";

/** 五个数排成一行（手机上两行）：全体和每位学生用同一种排法，上下对得齐。 */
function Numbers({ numbers }: { numbers: ExperienceNumbers }) {
  const { t } = useTranslation();
  const items = [
    { label: t("Questions asked"), value: numbers.questions },
    { label: t("Not answered"), value: numbers.failed, bad: numbers.failed > 0 },
    { label: t("Usual wait"), value: waitText(t, numbers.typical_wait_seconds) },
    { label: t("Longest wait"), value: waitText(t, numbers.slowest_wait_seconds) },
    { label: t("Cache hits"), value: percentText(numbers.cache_hit_rate) },
  ];
  return (
    <dl className="grid grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-5">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className={META_TEXT}>{item.label}</dt>
          <dd
            className={cn(
              "text-[14px] font-medium tabular-nums",
              item.bad ? "text-[var(--destructive)]" : "text-[var(--foreground)]",
            )}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function StudentRow({ student }: { student: StudentExperience }) {
  const { t, i18n } = useTranslation();
  const { tone, label } = verdict(student);
  const notes = [
    student.last_asked_at ? t("Last asked {{time}}", { time: formatWhen(student.last_asked_at, i18n.language) }) : "",
    student.disabled ? t("Account disabled") : "",
    student.slow ? t("Long waits: {{n}}", { n: student.slow }) : "",
    student.stopped ? t("Stopped by the student: {{n}}", { n: student.stopped }) : "",
    student.switched ? t("Switched relay: {{n}}", { n: student.switched }) : "",
  ].filter(Boolean);
  return (
    <li className={cn(HAIRLINE, "grid gap-2.5 py-4 first:border-t-0")} data-testid="experience-row">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className={cn(ROW_TITLE, "min-w-0 truncate")}>{student.username}</h3>
        <StatusLabel tone={tone}>{t(label)}</StatusLabel>
      </div>
      {student.questions > 0 ? <Numbers numbers={student} /> : null}
      {notes.length > 0 ? <p className={META_TEXT}>{notes.join(" · ")}</p> : null}
      {student.unreadable ? (
        <p className="text-[12px] leading-5 text-amber-700 dark:text-amber-400">
          {t("This student's call records could not be read, so waits and cache hits are missing.")}
        </p>
      ) : null}
      {student.troubles.length > 0 ? (
        <details className="group">
          <summary
            className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 text-[12.5px] font-medium text-[var(--foreground)] sm:[@media(hover:hover)]:min-h-8 [&::-webkit-details-marker]:hidden"
            aria-label={t("Which questions of {{name}}", { name: student.username })}
          >
            {t("Which questions")}
            <ChevronDown aria-hidden className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
          </summary>
          <ul className="mt-1 grid gap-1.5">
            {student.troubles.map((question) => (
              <li
                key={question.started_at}
                className="flex flex-wrap gap-x-3 text-[13px] leading-relaxed text-[var(--muted-foreground)]"
              >
                <span className="tabular-nums">{formatWhen(question.started_at, i18n.language)}</span>
                <span>{t(modeLabel(question.mode))}</span>
                <span className="text-[var(--foreground)]">{troubleText(t, question)}</span>
                {question.relays > 1 ? <span>{t("switched relay")}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  );
}

/**
 * 管理员页「学生体验」：每个学生提问后等多久、有没有没答成的、缓存命中多少。
 * 只有次数和时间，看不到问了什么。没答成和等得久的学生排在前面。
 */
export function StudentExperiencePage() {
  const { t } = useTranslation();
  const [days, setDays] = useState<number>(7);
  const [round, setRound] = useState(0);
  const [report, setReport] = useState<ExperienceReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    fetchExperience(days)
      .then((next) => {
        if (!current) return;
        setReport(next);
        setFailed(false);
      })
      .catch(() => {
        if (current) setFailed(true);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [days, round]);

  function choose(next: number) {
    if (next === days) return;
    setLoading(true);
    setDays(next);
  }

  function refresh() {
    setLoading(true);
    setRound((value) => value + 1);
  }

  return (
    <div className="max-w-3xl">
      <SettingsPageHeader
        title={t("Student experience")}
        description={t(
          "How long each student waits for an answer, and which questions got none. Only counts and times are kept here, never what was asked.",
        )}
        actions={
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            aria-busy={loading || undefined}
            className={pageActionClass("secondary")}
          >
            {loading ? (
              <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw aria-hidden className="h-3.5 w-3.5" />
            )}
            {t("Refresh")}
          </button>
        }
      />

      <div role="group" aria-label={t("Time range")} className="mb-4 flex flex-wrap gap-2">
        {PERIODS.map((period) => (
          <button
            key={period.days}
            type="button"
            aria-pressed={period.days === days}
            onClick={() => choose(period.days)}
            className={cn(
              "min-h-11 rounded-lg border px-3.5 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] sm:[@media(hover:hover)]:min-h-9",
              period.days === days
                ? "border-[var(--foreground)] text-[var(--foreground)]"
                : "border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
            )}
          >
            {t(period.label)}
          </button>
        ))}
      </div>

      {failed ? (
        <InlineAlert tone="danger" className="mb-4">
          {t("The student experience summary could not be loaded. Try again in a moment.")}
        </InlineAlert>
      ) : null}

      {!report && loading ? (
        <p className="flex items-center gap-2 text-[12.5px] text-[var(--muted-foreground)]" role="status">
          <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
          {t("Loading…")}
        </p>
      ) : null}

      {report ? (
        <div className={cn("transition-opacity", loading && "opacity-60")} aria-busy={loading || undefined}>
          <SettingSection
            title={t("All students")}
            description={t(
              "The wait runs from sending a question to the first word, retries included. Over {{seconds}} seconds counts as a long wait.",
              { seconds: report.slow_seconds },
            )}
          >
            <div className="py-3.5">
              <Numbers numbers={report.total} />
            </div>
          </SettingSection>
          <SettingSection
            title={t("Each student")}
            description={t("Students with unanswered questions or long waits come first.")}
          >
            {report.students.length === 0 ? (
              <p className="py-4 text-[13px] text-[var(--muted-foreground)]">{t("No student users yet")}</p>
            ) : (
              <ul>
                {report.students.map((student) => (
                  <StudentRow key={student.account_id} student={student} />
                ))}
              </ul>
            )}
          </SettingSection>
        </div>
      ) : null}
    </div>
  );
}
