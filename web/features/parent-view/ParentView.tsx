"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import Wordmark from "@/components/brand/Wordmark";
import { SettingRow, SettingSection } from "@/components/settings/shared";
import { gradeLabel } from "@/features/student-shell/grades";
import { Button, Skeleton } from "@/shared/ui";

import { fetchParentView, type ParentViewData, type ParentViewResult } from "./api";
import {
  chartBars,
  chartSummary,
  lastAskedText,
  monthDay,
  pageTitle,
  periodText,
  quotaView,
  type QuotaTone,
} from "./model";
import { useChineseT } from "./use-chinese-t";

type View = { kind: "loading" } | ParentViewResult;

const TONE_DOT: Record<QuotaTone, string> = {
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  stop: "bg-red-500",
};

function Value({ children }: { children: React.ReactNode }) {
  return <span className="text-[14px] tabular-nums text-[var(--foreground)]">{children}</span>;
}

/**
 * 家长看孩子学习情况的页面：不用登录，凭链接里的口令打开。
 * 只显示次数、题数、天数、时间和额度百分比；聊天内容、照片、问了什么、题目是什么，这里没有，后端也不给。
 */
export function ParentView({ token }: { token: string }) {
  const t = useChineseT();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    void fetchParentView(token, controller.signal).then((result) => {
      if (!cancelled) setView(result);
    });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [token, attempt]);

  // 中文包没到时和取数时是同一副占位，只是还没有字：中间不留一段空白，像链接坏了。
  const loading = !t || view.kind === "loading";
  return (
    <main className="space-y-1" lang={t ? "zh" : undefined} aria-busy={loading || undefined}>
      <div className="mb-6 flex justify-center">
        {t ? <h1 className="sr-only">{t("Study record")}</h1> : null}
        <Wordmark height={24} />
      </div>
      {!t || view.kind === "loading" ? (
        <div className="space-y-3" role="status" aria-label={t ? t("Loading") : undefined}>
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : view.kind === "closed" ? (
        <Notice
          title={t("This link no longer works")}
          body={t(
            "It may have been replaced by a new one, or switched off. Please ask whoever sent it to you for a new link.",
          )}
        />
      ) : view.kind === "unavailable" ? (
        <Notice
          title={t("Cannot open this right now")}
          body={t("Please try again in a moment.")}
          action={
            <Button
              onClick={() => {
                setView({ kind: "loading" });
                setAttempt((count) => count + 1);
              }}
              className="min-h-11 sm:[@media(hover:hover)]:min-h-10"
            >
              {t("Try again")}
            </Button>
          }
        />
      ) : (
        <div className="dt-detail-in space-y-1">
          <Report data={view.data} t={t} />
        </div>
      )}
    </main>
  );
}

function Notice({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <section
      role="status"
      className="dt-detail-in rounded-xl border border-[color-mix(in_srgb,var(--border)_60%,transparent)] bg-[color-mix(in_srgb,var(--muted)_10%,var(--background))] px-5 py-6 text-center"
    >
      <h2 className="text-[14px] font-semibold text-[var(--foreground)]">{title}</h2>
      <p className="mt-2 text-[13px] leading-relaxed text-[var(--muted-foreground)]">{body}</p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </section>
  );
}

function Report({ data, t }: { data: ParentViewData; t: ReturnType<typeof useChineseT> & object }) {
  const bars = chartBars(data.daily);
  const quota = quotaView(data.quota, t);
  const grade = gradeLabel(data.grade);
  const first = data.daily[0]?.date;
  const last = data.daily[data.daily.length - 1]?.date;

  return (
    <>
      <header className="mb-4 min-w-0">
        <h2 className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-[var(--foreground)]">
          {pageTitle(data.student_name, t)}
        </h2>
        {grade ? (
          <p className="mt-1 text-[12.5px] text-[var(--muted-foreground)]">{grade}</p>
        ) : null}
      </header>

      <SettingSection
        title={t("Questions asked")}
        description={t("Counted in Beijing time. Every question sent counts once.")}
      >
        <SettingRow
          title={t("This week")}
          description={t("Counted from Monday")}
          control={<Value>{periodText(data.week, t)}</Value>}
        />
        <SettingRow
          title={t("Last 7 days")}
          control={<Value>{periodText(data.recent, t)}</Value>}
        />
        <SettingRow
          title={t("Last question")}
          control={<Value>{lastAskedText(data.last_asked_at, data.generated_at, t)}</Value>}
        />
      </SettingSection>

      <SettingSection
        title={t("Last 14 days")}
        description={first && last ? `${monthDay(first)} – ${monthDay(last)}` : undefined}
      >
        <div className="pb-4 pt-2">
          <div role="img" aria-label={chartSummary(bars, t)} className="flex items-end gap-1">
            {bars.map((bar) => (
              <div key={bar.date} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                <div className="flex h-24 w-full flex-col items-center justify-end gap-0.5">
                  {bar.questions > 0 ? (
                    <span className="text-[12px] leading-none tabular-nums text-[var(--muted-foreground)]">
                      {bar.questions}
                    </span>
                  ) : null}
                  <div
                    data-testid="parent-bar"
                    data-date={bar.date}
                    data-questions={bar.questions}
                    className={
                      bar.questions > 0
                        ? "w-full max-w-5 rounded-sm bg-[var(--primary)]"
                        : "w-full max-w-5 rounded-sm bg-[var(--border)]"
                    }
                    style={{ height: bar.questions > 0 ? `${bar.heightPercent * 0.78}%` : "2px" }}
                  />
                </div>
                <span
                  className={`text-[12px] leading-none tabular-nums ${
                    bar.isToday
                      ? "font-semibold text-[var(--foreground)]"
                      : "text-[var(--muted-foreground)]"
                  }`}
                >
                  {bar.dayLabel}
                </span>
              </div>
            ))}
          </div>
        </div>
      </SettingSection>

      {data.study ? (
        <SettingSection
          title={t("Practice and solutions")}
          description={t("Last {{count}} days, today included.", { count: data.study.days })}
        >
          <SettingRow
            title={t("Practice questions answered")}
            control={<Value>{t("{{value}} questions", { value: data.study.answered })}</Value>}
          />
          <SettingRow
            title={t("Right on the first try")}
            description={t(
              "The first answer was right. Changing the answer afterwards does not count.",
            )}
            control={<Value>{t("{{value}} questions", { value: data.study.first_try })}</Value>}
          />
          <SettingRow
            title={t("Full solutions opened")}
            description={t(
              "Counted when the solve mode is used. Hints given in Q&A are not counted.",
            )}
            control={<Value>{t("{{value}} times", { value: data.study.full_solutions })}</Value>}
          />
        </SettingSection>
      ) : null}

      <SettingSection title={t("Quota")} description={t("Shown as percentages.")}>
        <div className="flex items-start gap-2.5 py-4">
          <span
            aria-hidden
            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONE_DOT[quota.tone]}`}
          />
          <p className="text-[14px] font-medium leading-snug text-[var(--foreground)]">
            {quota.headline}
          </p>
        </div>
        {quota.rows.map((row) => (
          <SettingRow key={row.title} title={row.title} control={<Value>{row.value}</Value>} />
        ))}
      </SettingSection>

      <p className="px-1 pb-8 pt-1 text-[12px] leading-relaxed text-[var(--muted-foreground)]">
        {t("You can only see counts, days and quota here. Chats, photos and the questions themselves are never shown.")}
        <br />
        {t("Refresh the page to see the latest numbers.")}
      </p>
    </>
  );
}
