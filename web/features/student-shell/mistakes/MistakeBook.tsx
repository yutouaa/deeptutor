"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { SettingsPageHeader } from "@/components/settings/shared";
import {
  deleteNotebookEntry,
  listNotebookEntries,
  updateNotebookEntry,
  type NotebookEntry,
} from "@/lib/notebook-api";
import { setPendingPrompt } from "@/lib/pending-prompt";
import { STUDENT_HOME } from "../routes";
import { MistakeCard } from "./MistakeCard";
import { mistakeFilter, practicePrompt, type MistakeTab } from "./model";

type LoadState = "loading" | "ready" | "error";

const TAB_BASE = "min-h-11 rounded-lg px-3.5 text-[13px] transition-colors sm:min-h-10";

/**
 * 学生的错题本页：「待复习」和「已掌握」两栏，各一串题。两栏一次取回来（各最多 200 条），
 * 点「已掌握」「移回待复习」「删除」都只在本页里把那道题挪走，不重新取一遍。
 */
export function MistakeBook() {
  const { t } = useTranslation();
  const router = useRouter();
  const [tab, setTab] = useState<MistakeTab>("open");
  const [open, setOpen] = useState<NotebookEntry[]>([]);
  const [mastered, setMastered] = useState<NotebookEntry[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const [reload, setReload] = useState(0);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [actionError, setActionError] = useState(false);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      listNotebookEntries(mistakeFilter("open")),
      listNotebookEntries(mistakeFilter("mastered")),
    ])
      .then(([todo, done]) => {
        if (!alive) return;
        setOpen(todo.items);
        setMastered(done.items);
        setState("ready");
      })
      .catch(() => {
        if (alive) setState("error");
      });
    return () => {
      alive = false;
    };
  }, [reload]);

  const retry = useCallback(() => {
    setState("loading");
    setReload((count) => count + 1);
  }, []);

  const toggleMastered = useCallback(
    async (entry: NotebookEntry) => {
      const next = !entry.resolved;
      setBusyId(entry.id);
      setActionError(false);
      try {
        await updateNotebookEntry(entry.id, { resolved: next });
        const moved = { ...entry, resolved: next };
        if (next) {
          setOpen((list) => list.filter((item) => item.id !== entry.id));
          setMastered((list) => [moved, ...list]);
        } else {
          setMastered((list) => list.filter((item) => item.id !== entry.id));
          setOpen((list) => [moved, ...list]);
        }
      } catch {
        setActionError(true);
      } finally {
        setBusyId(null);
      }
    },
    [],
  );

  const remove = useCallback(async (entry: NotebookEntry) => {
    setBusyId(entry.id);
    setActionError(false);
    try {
      await deleteNotebookEntry(entry.id);
      setOpen((list) => list.filter((item) => item.id !== entry.id));
      setMastered((list) => list.filter((item) => item.id !== entry.id));
    } catch {
      setActionError(true);
    } finally {
      setBusyId(null);
    }
  }, []);

  const practiceAgain = useCallback(
    (entry: NotebookEntry) => {
      // 只把话放进新对话的输入框，学生读过、自己按发送才会提问。
      setPendingPrompt(practicePrompt(entry));
      router.push(STUDENT_HOME);
    },
    [router],
  );

  const shown = tab === "open" ? open : mastered;

  return (
    <div className="mx-auto w-full max-w-[640px] space-y-4 px-6 py-10">
      <SettingsPageHeader
        title={t("Mistake book")}
        description={t("Questions you got wrong and answers you saved, to go over again.")}
      />

      <div role="tablist" aria-label={t("Mistake book")} className="flex gap-1.5">
        {(["open", "mastered"] as const).map((key) => {
          const active = tab === key;
          const count = key === "open" ? open.length : mastered.length;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(key)}
              className={`${TAB_BASE} ${
                active
                  ? "bg-[var(--accent)] font-medium text-[var(--foreground)]"
                  : "text-[var(--muted-foreground)] hover:bg-[color-mix(in_srgb,var(--muted)_60%,transparent)] hover:text-[var(--foreground)]"
              }`}
            >
              {key === "open" ? t("To review") : t("Mastered questions")}
              {state === "ready" ? ` · ${count}` : ""}
            </button>
          );
        })}
      </div>

      {actionError ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50/60 px-3 py-2 text-sm text-red-600 dark:border-red-900 dark:bg-red-950/20 dark:text-red-400">
          {t("That did not go through. Please try again.")}
        </p>
      ) : null}

      {state === "loading" ? (
        <p className="py-8 text-center text-sm text-[var(--muted-foreground)]">{t("Loading…")}</p>
      ) : state === "error" ? (
        <div className="space-y-3 py-8 text-center">
          <p className="text-sm text-[var(--muted-foreground)]">
            {t("Could not load your mistake book.")}
          </p>
          <button
            type="button"
            onClick={retry}
            className="min-h-11 rounded-lg border border-[var(--border)] px-3.5 text-[12.5px] text-[var(--foreground)] transition-colors hover:bg-[color-mix(in_srgb,var(--muted)_60%,transparent)] sm:min-h-10"
          >
            {t("Try again")}
          </button>
        </div>
      ) : shown.length === 0 ? (
        <p
          data-testid="mistakes-empty"
          className="rounded-xl border border-dashed border-[var(--border)] px-4 py-10 text-center text-sm text-[var(--muted-foreground)]"
        >
          {tab === "open"
            ? t("Nothing to review. A question you get wrong in practice lands here, and you can save any answer with the bookmark under it in a chat.")
            : t("Nothing marked as mastered yet.")}
        </p>
      ) : (
        <ul className="space-y-3">
          {shown.map((entry) => (
            <MistakeCard
              key={entry.id}
              entry={entry}
              busy={busyId === entry.id}
              onToggleMastered={() => void toggleMastered(entry)}
              onDelete={() => void remove(entry)}
              onPracticeAgain={() => practiceAgain(entry)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
