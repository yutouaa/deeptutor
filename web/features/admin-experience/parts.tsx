"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { momentHref } from "@/features/admin-server/model";
import { formatWhen } from "@/features/wechat/copy";
import { META_TEXT } from "@/features/wechat/ui";
import { cn } from "@/shared/ui";
import type { ExperienceNumbers, StudentExperience } from "./api";
import { modeLabel, percentText, troubleText, waitText } from "./model";

/* 「学生体验」页和单个学生的数据页共用的两块。 */

/** 五个数排成一行（手机上两行）：全体和每位学生用同一种排法，上下对得齐。 */
export function ExperienceNumbersRow({ numbers }: { numbers: ExperienceNumbers }) {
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

/** 没答成和等得久的那几次，点开才看；一次都没有就什么也不显示。 */
export function TroubledQuestions({ student }: { student: StudentExperience }) {
  const { t, i18n } = useTranslation();
  if (student.troubles.length === 0) return null;
  return (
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
            <Link
              href={momentHref(question.started_at, question.wait_seconds ?? question.total_seconds ?? 0)}
              className="underline underline-offset-2 hover:text-[var(--foreground)] [@media(hover:none)]:-my-3 [@media(hover:none)]:inline-flex [@media(hover:none)]:min-h-11 [@media(hover:none)]:items-center"
            >
              {t("Server at that time")}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
