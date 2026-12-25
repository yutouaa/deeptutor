"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import { BookMarked } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { SettingsPageHeader } from "@/components/ui/page-kit";
import { useConfirm } from "@/components/ui/useConfirm";
import {
  deleteNotebookEntry,
  listNotebookEntries,
  updateNotebookEntry,
  type NotebookEntry,
} from "@/lib/notebook-api";
import { setPendingPrompt } from "@/lib/pending-prompt";
import { Button, cn, EmptyState, InlineAlert, Skeleton } from "@/shared/ui";
import { STUDENT_HOME } from "../routes";
import { formulasReady } from "./formulas-ready";
import { leaveList } from "./leave-motion";
import { MistakeCard, type CardPhase } from "./MistakeCard";
import { mistakeFilter, practicePrompt, type MistakeTab } from "./model";

type LoadState = "loading" | "ready" | "error";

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
  // 每道题各记各的：网慢时学生会接着点下一道，不能让后点的把先点的状态冲掉。
  const [phases, setPhases] = useState<ReadonlyMap<number, CardPhase>>(() => new Map());
  const runningRef = useRef(new Set<number>());
  // 拿掉一道题之后，下面的卡片还在滑上来的有几次。
  const [sliding, setSliding] = useState(0);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [opening, startOpening] = useTransition();
  const listRef = useRef<HTMLUListElement>(null);
  const [confirm, confirmDialog] = useConfirm();

  useEffect(() => {
    let alive = true;
    void Promise.all([
      listNotebookEntries(mistakeFilter("open")),
      listNotebookEntries(mistakeFilter("mastered")),
      formulasReady(),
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

  // 「再练一道」去的就是聊天页：先备好，慢手机上点下去不用干等。
  useEffect(() => {
    if (state === "ready") router.prefetch(STUDENT_HOME);
  }, [router, state]);

  /** 先问服务器，成了才把这道题从眼前拿走；没成就留在原地，在它自己下面说一声。 */
  const change = useCallback(
    async (entry: NotebookEntry, request: () => Promise<unknown>, apply: () => void) => {
      if (runningRef.current.has(entry.id)) return;
      runningRef.current.add(entry.id);
      const enter = (phase: CardPhase | null) =>
        setPhases((current) => {
          const next = new Map(current);
          if (phase) next.set(entry.id, phase);
          else next.delete(entry.id);
          return next;
        });
      enter("busy");
      const done = await request().then(
        () => true,
        () => false,
      );
      if (!done) {
        runningRef.current.delete(entry.id);
        enter("failed");
        return;
      }
      enter("leaving");
      const card = listRef.current?.querySelector(`[data-entry-id="${entry.id}"]`) ?? null;
      await leaveList(card, () => {
        runningRef.current.delete(entry.id);
        flushSync(() => {
          apply();
          enter(null);
          setSliding((count) => count + 1);
        });
      });
      setSliding((count) => count - 1);
    },
    [],
  );

  const toggleMastered = useCallback(
    (entry: NotebookEntry) => {
      const next = !entry.resolved;
      const moved = { ...entry, resolved: next };
      void change(
        entry,
        () => updateNotebookEntry(entry.id, { resolved: next }),
        () => {
          const [from, to] = next ? [setOpen, setMastered] : [setMastered, setOpen];
          from((list) => list.filter((item) => item.id !== entry.id));
          to((list) => [moved, ...list]);
        },
      );
    },
    [change],
  );

  const remove = useCallback(
    async (entry: NotebookEntry) => {
      const confirmed = await confirm({
        title: t("Delete this question?"),
        body: t("It leaves your mistake book. This cannot be undone."),
        confirmLabel: t("Yes, delete"),
        tone: "danger",
      });
      if (!confirmed) return;
      void change(
        entry,
        () => deleteNotebookEntry(entry.id),
        () => {
          setOpen((list) => list.filter((item) => item.id !== entry.id));
          setMastered((list) => list.filter((item) => item.id !== entry.id));
        },
      );
    },
    [change, confirm, t],
  );

  const practiceAgain = useCallback(
    (entry: NotebookEntry) => {
      // 只把话放进新对话的输入框，学生读过、自己按发送才会提问。
      setPendingPrompt(practicePrompt(entry));
      setOpeningId(entry.id);
      startOpening(() => router.push(STUDENT_HOME));
    },
    [router],
  );

  const shown = tab === "open" ? open : mastered;

  return (
    <div className="mx-auto w-full max-w-[640px] px-6 py-10">
      <SettingsPageHeader
        title={t("Mistake book")}
        description={t("Questions you got wrong and answers you saved, to go over again.")}
      />

      {/* 官方练习页（PracticePage）的下划线标签。 */}
      <div role="tablist" aria-label={t("Mistake book")} className="mb-5 flex gap-5 border-b border-border">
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
              className={cn(
                "-mb-px border-b-2 px-1 pb-3 text-[14px] [@media(hover:none)]:min-h-11",
                active
                  ? "border-primary font-semibold text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {key === "open" ? t("To review") : t("Mastered questions")}{" "}
              {/* 数量没取到也先占着位置，不然它一出来，旁边那一栏就从手指底下挪开。 */}
              <span
                aria-hidden={state !== "ready" || undefined}
                className={cn(
                  "ml-1 inline-block min-w-[1.25em] text-left text-[12px] tabular-nums text-muted-foreground",
                  state !== "ready" && "invisible",
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {state === "loading" ? (
        <div role="status" aria-label={t("Loading…")} className="space-y-3">
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      ) : state === "error" ? (
        <InlineAlert
          tone="danger"
          action={
            <Button variant="secondary" size="sm" onClick={retry}>
              {t("Try again")}
            </Button>
          }
        >
          {t("Could not load your mistake book.")}
        </InlineAlert>
      ) : shown.length === 0 ? (
        <div data-testid="mistakes-empty" className="dt-detail-in">
          {tab === "open" ? (
            <EmptyState
              icon={<BookMarked aria-hidden size={18} />}
              title={t("Nothing to review")}
              description={t("A question you get wrong in practice lands here, and you can save any answer with the bookmark under it in a chat.")}
            />
          ) : (
            <EmptyState icon={<BookMarked aria-hidden size={18} />} title={t("Nothing marked as mastered yet.")} />
          )}
        </div>
      ) : (
        // 一道题正在离开时整串先不收点击：第二下会落到刚滑上来的下一道题上。
        <ul
          ref={listRef}
          className={cn(
            "dt-detail-in space-y-3",
            (sliding > 0 || [...phases.values()].includes("leaving")) && "pointer-events-none",
          )}
        >
          {shown.map((entry) => (
            <MistakeCard
              key={entry.id}
              entry={entry}
              phase={phases.get(entry.id)}
              opening={opening && openingId === entry.id}
              onToggleMastered={toggleMastered}
              onDelete={remove}
              onPracticeAgain={practiceAgain}
            />
          ))}
        </ul>
      )}
      {confirmDialog}
    </div>
  );
}
