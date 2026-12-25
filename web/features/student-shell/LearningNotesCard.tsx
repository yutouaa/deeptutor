"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/ui/useConfirm";
import { BUTTON_SIZE, HAIRLINE, META_TEXT, ROW_TEXT, ROW_TITLE } from "@/features/wechat/ui";
import {
  forgetLearningNotes,
  getOwnLearningNotes,
  type LearningNote,
  type LearningNotes,
} from "@/lib/profile-api";
import { Button, cn } from "@/shared/ui";
import { AccountSection } from "./AccountSection";

const DELETE = "hover:text-red-600 dark:hover:text-red-400";

/**
 * 学生账号页里的「AI 记得的学习情况」：AI 自动整理的薄弱点和常错题型，学生看得到、删得掉。
 * 读不到，或者管理员关了记忆又没有记过东西时，整张卡片不出现。
 *
 * `onSettled`：有没有这张卡片已经知道了（或读不到），账号页等它，好把几张卡片一起放出来。要传稳定的函数。
 */
export function LearningNotesCard({ onSettled }: { onSettled?: () => void } = {}) {
  const { t } = useTranslation();
  const [data, setData] = useState<LearningNotes | null>(null);
  // 正在删的那一条；全部清掉时是 "all"。
  const [busy, setBusy] = useState<number | "all" | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  useEffect(() => {
    let alive = true;
    getOwnLearningNotes()
      .then((next) => {
        if (alive) setData(next);
      })
      .catch(() => {
        // 读不到就不显示这张卡片，不影响账号页的其他内容。
      })
      .finally(() => {
        if (alive) onSettled?.();
      });
    return () => {
      alive = false;
    };
  }, [onSettled]);

  if (!data || (!data.enabled && data.notes.length === 0)) return null;

  async function forget(note?: LearningNote) {
    const confirmed = await confirm({
      title: note ? t("Forget this one?") : t("Forget everything?"),
      body: note ? note.text : t("The AI will no longer use any of these when it teaches you."),
      confirmLabel: note ? t("Forget") : t("Forget everything"),
      tone: "danger",
    });
    if (!confirmed) return;
    setBusy(note ? note.id : "all");
    setFailed(false);
    try {
      await forgetLearningNotes(note?.id);
      setData((current) =>
        current && {
          ...current,
          notes: note ? current.notes.filter((item) => item.id !== note.id) : [],
        },
      );
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  }

  const kindText: Record<string, string> = {
    weak_point: t("Where you get stuck"),
    question_type: t("Question types you often miss"),
  };
  // 薄弱点在前，常错题型在后；同一类里照服务器给的先后。
  const rows = [
    ...data.notes.filter((note) => note.kind === "weak_point"),
    ...data.notes.filter((note) => note.kind !== "weak_point"),
  ];

  return (
    <AccountSection
      testId="learning-notes"
      className="dt-detail-in"
      title={t("What the AI remembers about your learning")}
      description={
        data.enabled
          ? t(
              "The AI picks up where you get stuck from your questions and practice, and pays extra attention there next time. Parents cannot see this.",
            )
          : t(
              "This is switched off: the AI no longer adds to these notes or uses them. You can delete what is left. Parents cannot see this.",
            )
      }
    >
      {data.notes.length === 0 ? (
        <p className={cn(ROW_TEXT, "py-4")}>
          {t("Nothing noted yet. It fills in by itself after you ask and practise for a while.")}
        </p>
      ) : (
        <ul>
          {rows.map((note) => (
            <li key={note.id} className={cn(HAIRLINE, "flex items-center gap-3 py-3 first:border-t-0")}>
              <div className="min-w-0 flex-1">
                <p className={cn(ROW_TITLE, "[overflow-wrap:anywhere]")}>{note.text}</p>
                <p className={cn(ROW_TEXT, "mt-0.5")}>
                  {[note.subject, kindText[note.kind], note.status === "improving" ? t("Getting better") : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <Button
                variant="ghost"
                onClick={() => void forget(note)}
                loading={busy === note.id}
                disabled={busy !== null}
                icon={<Trash2 aria-hidden className="h-3.5 w-3.5" />}
                aria-label={t("Forget: {{what}}", { what: note.text })}
                className={cn(BUTTON_SIZE, DELETE, "-mr-3.5 shrink-0")}
              >
                {t("Forget")}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {failed ? (
        <p role="alert" className="pb-3 text-[12.5px] leading-relaxed text-red-600 dark:text-red-400">
          {t("Could not save. Please try again.")}
        </p>
      ) : null}
      {data.enabled || data.notes.length > 1 ? (
        <div className={cn(HAIRLINE, "flex flex-col items-start gap-1 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6")}>
          {data.enabled ? (
            <p className={META_TEXT}>
              {t("Each update uses a little of your quota. It waits when less than 20% of this week's is left.")}
            </p>
          ) : null}
          {data.notes.length > 1 ? (
            <Button
              variant="ghost"
              onClick={() => void forget()}
              loading={busy === "all"}
              disabled={busy !== null}
              icon={<Trash2 aria-hidden className="h-3.5 w-3.5" />}
              className={cn(BUTTON_SIZE, DELETE, "-ml-3.5 shrink-0 sm:-mr-3.5 sm:ml-0")}
            >
              {t("Forget everything")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {confirmDialog}
    </AccountSection>
  );
}
