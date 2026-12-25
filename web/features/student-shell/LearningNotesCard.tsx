"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/ui/useConfirm";
import { BUTTON_SIZE, META_TEXT } from "@/features/wechat/ui";
import {
  forgetLearningNotes,
  getOwnLearningNotes,
  type LearningNote,
  type LearningNotes,
} from "@/lib/profile-api";
import { Button, cn } from "@/shared/ui";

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

  const groups = [
    { kind: "weak_point", title: t("Where you get stuck") },
    { kind: "question_type", title: t("Question types you often miss") },
  ];

  return (
    <section
      data-testid="learning-notes"
      className="dt-detail-in rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-sm"
    >
      <h2 className="text-sm font-semibold text-[var(--foreground)]">{t("What the AI remembers about your learning")}</h2>
      <p className="mt-0.5 text-sm leading-relaxed text-[var(--muted-foreground)]">
        {t(
          "The AI picks up where you get stuck from your questions and practice, and pays extra attention there next time. Parents cannot see this.",
        )}
      </p>
      {data.enabled ? (
        <p className={cn(META_TEXT, "mt-1")}>
          {t("Each update uses a little of your quota. It waits when less than 20% of this week's is left.")}
        </p>
      ) : null}

      {data.notes.length === 0 ? (
        <p className="mt-3 text-[13px] leading-relaxed text-[var(--muted-foreground)]">
          {t("Nothing noted yet. It fills in by itself after you ask and practise for a while.")}
        </p>
      ) : (
        groups.map(({ kind, title }) => {
          const notes = data.notes.filter((note) => note.kind === kind);
          if (notes.length === 0) return null;
          return (
            <div key={kind} className="mt-4">
              <h3 className={META_TEXT}>{title}</h3>
              <ul className="mt-1 divide-y divide-[color-mix(in_srgb,var(--border)_50%,transparent)]">
                {notes.map((note) => (
                  <li key={note.id} className="flex items-center gap-2 py-1">
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] leading-relaxed text-[var(--foreground)] [overflow-wrap:anywhere]">
                        {note.text}
                      </p>
                      <p className={META_TEXT}>
                        {[note.subject, note.status === "improving" ? t("Getting better") : ""]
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
            </div>
          );
        })
      )}

      {failed ? (
        <p role="alert" className="mt-3 text-[12.5px] leading-relaxed text-red-600 dark:text-red-400">
          {t("Could not save. Please try again.")}
        </p>
      ) : null}
      {data.notes.length > 1 ? (
        <Button
          variant="ghost"
          onClick={() => void forget()}
          loading={busy === "all"}
          disabled={busy !== null}
          className={cn(BUTTON_SIZE, DELETE, "-ml-3.5 mt-2")}
        >
          {t("Forget everything")}
        </Button>
      ) : null}
      {confirmDialog}
    </section>
  );
}
