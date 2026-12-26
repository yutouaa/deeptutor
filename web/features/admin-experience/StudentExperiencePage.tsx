"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  HAIRLINE,
  META_TEXT,
  RefreshButton,
  RetryButton,
  ROW_TITLE,
  SegmentedButtons,
  SettingSection,
  SettingsPageHeader,
  StatusLabel,
} from "@/components/ui/page-kit";
import { studentDataPath } from "@/features/admin-data/model";
import { formatWhen } from "@/features/wechat/copy";
import { cn, InlineAlert, Skeleton } from "@/shared/ui";
import { fetchExperience, type ExperienceReport, type StudentExperience } from "./api";
import { PERIODS, verdict } from "./model";
import { ExperienceNumbersRow, TroubledQuestions } from "./parts";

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
        <h3 className={cn(ROW_TITLE, "min-w-0")}>
          <Link
            href={studentDataPath(student.account_id)}
            className="inline-flex max-w-full items-center hover:underline [@media(hover:none)]:-my-2.5 [@media(hover:none)]:min-h-11 [@media(hover:none)]:min-w-11"
          >
            <span className="truncate">{student.username}</span>
          </Link>
        </h3>
        <StatusLabel tone={tone}>{t(label)}</StatusLabel>
      </div>
      {student.questions > 0 ? <ExperienceNumbersRow numbers={student} /> : null}
      {notes.length > 0 ? <p className={META_TEXT}>{notes.join(" · ")}</p> : null}
      {student.unreadable ? (
        <p className={cn(META_TEXT, "text-warning-foreground")}>
          {t("This student's call records could not be read, so waits and cache hits are missing.")}
        </p>
      ) : null}
      <TroubledQuestions student={student} />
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
    setLoading(true);
    setDays(next);
  }

  function refresh() {
    setLoading(true);
    setRound((value) => value + 1);
  }

  return (
    <div>
      <SettingsPageHeader
        title={t("Student experience")}
        description={t(
          "How long each student waits for an answer, and which questions got none. Only counts and times are kept here, never what was asked.",
        )}
        actions={<RefreshButton loading={loading} onClick={refresh} />}
      />

      <div className="mb-4">
        <SegmentedButtons
          label={t("Time range")}
          options={PERIODS.map((period) => ({ value: period.days, label: t(period.label) }))}
          value={days}
          onChange={choose}
        />
      </div>

      {failed ? (
        <InlineAlert tone="danger" className="mb-4" action={<RetryButton onClick={refresh} disabled={loading} />}>
          {t("The student experience summary could not be loaded. Try again in a moment.")}
        </InlineAlert>
      ) : null}

      {!report && loading ? (
        <div role="status" className="grid gap-4">
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
          <span className="sr-only">{t("Loading…")}</span>
        </div>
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
              <ExperienceNumbersRow numbers={report.total} />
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
