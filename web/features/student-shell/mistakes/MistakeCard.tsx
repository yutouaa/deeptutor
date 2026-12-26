"use client";

/* eslint-disable own-pages/theme-color -- 对的绿、错的红、讲解的蓝，和官方答题卡（components/space/question-bank/QuestionCard.tsx）是同一组颜色 */

import Link, { useLinkStatus } from "next/link";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { CheckCheck, Loader2, MessageSquare, Repeat, RotateCcw, Trash2 } from "lucide-react";
import MarkdownRenderer from "@/components/common/MarkdownRenderer";
import type { NotebookEntry } from "@/lib/notebook-api";
import { practiceMarkdown } from "@/lib/practice-content";
import { optionIsAnswer, questionResult } from "@/lib/question-bank-answers";
import { cn, InlineAlert } from "@/shared/ui";
import { isChatSaved, readableExplanation } from "./model";

/**
 * 标掉、移回或删除走到哪一步：`busy` 在等服务器答应；`leaving` 答应了，正在淡出，
 * 淡完就从列表里拿掉；`failed` 上一次没成。
 */
export type CardPhase = "busy" | "leaving" | "failed";

interface MistakeCardProps {
  entry: NotebookEntry;
  phase?: CardPhase;
  /** 点了「再练一道」，聊天页还在打开。 */
  opening: boolean;
  onToggleMastered: (entry: NotebookEntry) => void;
  onDelete: (entry: NotebookEntry) => void;
  onPracticeAgain: (entry: NotebookEntry) => void;
}

const CHIP = "rounded-md bg-[var(--muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--muted-foreground)]";

function AnswerBox({
  label,
  body,
  tone,
}: {
  label: string;
  body: string;
  tone: "correct" | "wrong" | "neutral";
}) {
  const toneClass =
    tone === "wrong"
      ? "border-red-200/60 bg-red-50/40 dark:border-red-900/40 dark:bg-red-950/15"
      : tone === "correct"
        ? "border-green-200/60 bg-green-50/40 dark:border-green-900/40 dark:bg-green-950/15"
        : "border-[var(--border)] bg-[color-mix(in_srgb,var(--muted)_30%,transparent)]";
  const labelClass =
    tone === "wrong"
      ? "text-red-500 dark:text-red-400"
      : tone === "correct"
        ? "text-green-600 dark:text-green-400"
        : "text-[var(--muted-foreground)]";
  return (
    <div className={`rounded-lg border px-3 py-2 ${toneClass}`}>
      <div className={`mb-1 text-[11px] font-medium tracking-wide ${labelClass}`}>{label}</div>
      <div className="text-[13px] text-[var(--foreground)]">
        {body ? (
          <MarkdownRenderer
            learningTextSize={16}
            content={body}
            variant="prose"
            className="text-[13px] leading-relaxed"
            enableMath
          />
        ) : (
          <span className="text-[var(--muted-foreground)]">—</span>
        )}
      </div>
    </div>
  );
}

// 官方卡片下面的动作：没有边框的文字按钮。每道题一排带框的按钮，一页看下来全是框。
const ACTION = "dt-quiet-button disabled:opacity-50 [@media(hover:none)]:min-h-11";

/** 「回到那次对话」的图标：点下去到对话打开之间换成转圈。只能放在 `<Link>` 里面。 */
function BackIcon() {
  const { pending } = useLinkStatus();
  return pending ? (
    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
  ) : (
    <MessageSquare className="h-3.5 w-3.5" aria-hidden />
  );
}

/**
 * 错题本里的一道题：题目、选项（选错的标红、对的标绿）、答案和讲解，下面三个动作——
 * 再练一道、标成已掌握、删掉。长的讲解默认收起，不让一页长文把后面的题挤到屏幕外。
 *
 * 一栏最多 200 道，每道都要排 Markdown 和公式：包了 `memo`，点其中一道时别的不重画，
 * 所以传进来的回调必须是稳定的，题目由卡片自己带上。
 */
export const MistakeCard = memo(function MistakeCard({
  entry,
  phase,
  opening,
  onToggleMastered,
  onDelete,
  onPracticeAgain,
}: MistakeCardProps) {
  const { t } = useTranslation();
  const options = entry.options || {};
  const hasOptions = Object.keys(options).length > 0;
  const saved = isChatSaved(entry);
  const explanation = readableExplanation(entry.explanation);
  const result = questionResult(entry);
  const hasSession = Boolean(entry.session_id);
  const leaving = phase === "leaving";
  const busy = phase === "busy" || leaving;

  return (
    <li
      data-testid="mistake-card"
      data-entry-id={entry.id}
      className={cn(
        "rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-3.5",
        "transition-opacity duration-[var(--motion-base)]",
        busy && "pointer-events-none",
        leaving ? "opacity-0" : busy && "opacity-60",
      )}
    >
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className={CHIP}>{saved ? t("Saved from a chat") : t("From practice questions")}</span>
        {entry.difficulty ? <span className={CHIP}>{entry.difficulty}</span> : null}
        {entry.resolved ? (
          <span className="rounded-md bg-green-100 px-1.5 py-0.5 text-[11px] font-semibold text-green-700 dark:bg-green-950/30 dark:text-green-400">
            {t("Mastered questions")}
          </span>
        ) : null}
      </div>

      <div className="min-w-0 text-[14px] text-foreground" data-testid="mistake-question">
        <MarkdownRenderer
          learningTextSize={16}
          content={practiceMarkdown(entry.question)}
          variant="prose"
          className="text-[14px] leading-relaxed [overflow-wrap:anywhere] [&_pre]:max-w-full [&_pre]:overflow-x-auto"
          allowHtml={false}
        />
      </div>

      {hasOptions ? (
        <div className="mt-3 space-y-1">
          {Object.entries(options).map(([key, text]) => {
            const picked = optionIsAnswer(key, text, entry.user_answer || "");
            const right = optionIsAnswer(key, text, entry.correct_answer || "");
            const wrongPick = picked && result === "incorrect";
            return (
              <div
                key={key}
                className={`flex items-start gap-2.5 rounded-lg border px-3 py-1.5 text-[13px] ${
                  right
                    ? "border-green-200 bg-green-50/60 dark:border-green-900 dark:bg-green-950/20"
                    : wrongPick
                      ? "border-red-200 bg-red-50/60 dark:border-red-900 dark:bg-red-950/20"
                      : "border-transparent bg-[color-mix(in_srgb,var(--muted)_30%,transparent)]"
                }`}
              >
                <span
                  className={`mt-px shrink-0 font-semibold ${
                    right
                      ? "text-green-600 dark:text-green-400"
                      : wrongPick
                        ? "text-red-600 dark:text-red-400"
                        : "text-[var(--muted-foreground)]"
                  }`}
                >
                  {key}.
                </span>
                <div className="min-w-0 flex-1 text-[var(--foreground)] [overflow-wrap:anywhere]">
                  <MarkdownRenderer
                    learningTextSize={16}
                    content={practiceMarkdown(text)}
                    variant="compact"
                    className="text-[13px] [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_p]:my-0"
                    allowHtml={false}
                  />
                </div>
                {right ? (
                  <span className="mt-px shrink-0 text-[11px] font-medium text-green-600 dark:text-green-400">
                    ✓ {t("Correct")}
                  </span>
                ) : null}
                {wrongPick ? (
                  <span className="mt-px shrink-0 text-[11px] font-medium text-red-600 dark:text-red-400">
                    ✗ {t("Your pick")}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {(explanation || (!hasOptions && !saved)) ? (
        <details className="mt-3 space-y-2">
          <summary className="cursor-pointer py-1 text-xs [@media(hover:none)]:py-3.5 font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
            {t("Answer and explanation")}
          </summary>
          {!hasOptions && !saved ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <AnswerBox
                label={result === "incorrect" ? `${t("Your Answer")} ✗` : t("Your Answer")}
                body={entry.user_answer}
                tone={result === "incorrect" ? "wrong" : "neutral"}
              />
              <AnswerBox
                label={t("Reference Answer")}
                body={entry.correct_answer}
                tone="correct"
              />
            </div>
          ) : null}
          {explanation ? (
            <div className="rounded-lg border border-blue-200/60 bg-blue-50/30 px-3 py-2 dark:border-blue-900/40 dark:bg-blue-950/15">
              <div className="mb-1 text-[11px] font-medium tracking-wide text-blue-600 dark:text-blue-400">
                {saved ? t("The explanation you saved") : t("Explanation")}
              </div>
              <div className="text-[13px] leading-relaxed text-[var(--foreground)]">
                <MarkdownRenderer
                  learningTextSize={16}
                  content={explanation}
                  variant="prose"
                  className="text-[13px] leading-relaxed"
                  enableMath
                />
              </div>
            </div>
          ) : null}
        </details>
      ) : null}

      {/* 第一个按钮的字和上面的题目左对齐，最后一个的图标和右边对齐。 */}
      <div className="-mx-2.5 mt-2 flex flex-wrap items-center gap-x-1">
        <button
          type="button"
          onClick={() => onPracticeAgain(entry)}
          disabled={opening}
          aria-busy={opening || undefined}
          className={ACTION}
        >
          {opening ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          ) : (
            <Repeat className="h-3.5 w-3.5" aria-hidden />
          )}
          {t("Practice a similar one")}
        </button>
        <button
          type="button"
          onClick={() => onToggleMastered(entry)}
          disabled={busy}
          className={ACTION}
        >
          {entry.resolved ? (
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
          ) : (
            <CheckCheck className="h-3.5 w-3.5" aria-hidden />
          )}
          {entry.resolved ? t("Move back to review") : t("Mark as mastered")}
        </button>
        {hasSession ? (
          <Link
            href={`/chat/${encodeURIComponent(entry.session_id)}`}
            prefetch={false}
            className={ACTION}
          >
            <BackIcon />
            {t("Back to that chat")}
          </Link>
        ) : null}
        <button
          type="button"
          onClick={() => onDelete(entry)}
          disabled={busy}
          aria-label={t("Delete")}
          className={cn(ACTION, "is-icon ml-auto hover:!text-destructive [@media(hover:none)]:min-w-11")}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {/* 写在这张卡上而不是页面顶上：学生多半已经滚到下面，顶上的提示看不见。 */}
      {phase === "failed" ? (
        <InlineAlert tone="danger" className="dt-detail-in mt-2 px-3 py-2 text-[12.5px]">
          {t("That did not go through. Please try again.")}
        </InlineAlert>
      ) : null}
    </li>
  );
});
