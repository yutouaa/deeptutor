"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { RefreshCw, UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { listUsers, type UserRecord } from "@/lib/admin-api";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { GrantEditor } from "@/features/multi-user/components/GrantEditor";
import { BookPermissionEditor } from "@/features/multi-user/components/BookPermissionEditor";
import { LearnerProfileEditor } from "@/features/multi-user/components/LearnerProfileEditor";
import { GuardianRelationshipsEditor } from "@/features/multi-user/components/GuardianRelationshipsEditor";
import { presetLabel } from "@/features/admin-users/preset-label";
import { StudentAccessNote } from "@/features/student-shell/StudentAccessNote";
import { cn } from "@/shared/ui";

type LeaveAction =
  | { kind: "select"; userId: string }
  | { kind: "route" | "history"; href: string }
  | { kind: "refresh" };

type DirtyState = Record<"grant" | "books" | "profile" | "guardians", boolean>;

function AccessWorkspace() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useSearchParams();
  const requestedId = params.get("user");
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(requestedId);
  const [dirtyParts, setDirtyParts] = useState<DirtyState>({
    grant: false,
    books: false,
    profile: false,
    guardians: false,
  });
  const [pendingLeave, setPendingLeave] = useState<LeaveAction | null>(null);
  const [loading, setLoading] = useState(true);
  // 每次重读名单加一，编进四个编辑器的 key：它们跟着重新取数，点了「放弃」的改动也随之丢掉。
  const [round, setRound] = useState(0);
  const [error, setError] = useState("");
  const currentUrlRef = useRef("");
  const bypassPopstateRef = useRef(false);
  const dirty = Object.values(dirtyParts).some(Boolean);

  const setEditorDirty = useCallback(
    (key: keyof DirtyState, value: boolean) => {
      setDirtyParts((current) =>
        current[key] === value ? current : { ...current, [key]: value },
      );
    },
    [],
  );
  const onGrantDirty = useCallback((value: boolean) => setEditorDirty("grant", value), [setEditorDirty]);
  const onBooksDirty = useCallback((value: boolean) => setEditorDirty("books", value), [setEditorDirty]);
  const onProfileDirty = useCallback((value: boolean) => setEditorDirty("profile", value), [setEditorDirty]);
  const onGuardiansDirty = useCallback((value: boolean) => setEditorDirty("guardians", value), [setEditorDirty]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const next = (await listUsers()).filter((user) => user.role !== "admin");
      setUsers(next);
      setSelectedId((current) => {
        if (requestedId) return next.some((user) => user.id === requestedId) ? requestedId : null;
        return current && next.some((user) => user.id === current) ? current : next[0]?.id ?? null;
      });
      setDirtyParts({ grant: false, books: false, profile: false, guardians: false });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Failed to load users"));
    } finally {
      setRound((value) => value + 1);
      setLoading(false);
    }
  }, [requestedId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!currentUrlRef.current) currentUrlRef.current = window.location.href;
    const onPopstate = () => {
      const target = window.location.href;
      if (bypassPopstateRef.current || !dirty) {
        bypassPopstateRef.current = false;
        currentUrlRef.current = target;
        return;
      }
      window.history.pushState(window.history.state, "", currentUrlRef.current);
      setPendingLeave({ kind: "history", href: target });
    };
    window.addEventListener("popstate", onPopstate);
    return () => window.removeEventListener("popstate", onPopstate);
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    const onClickCapture = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(target instanceof HTMLAnchorElement) || target.target === "_blank" || target.hasAttribute("download")) return;
      const href = target.getAttribute("href") ?? "";
      if (!href) return;
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search && url.hash === window.location.hash)) return;
      event.preventDefault();
      event.stopPropagation();
      setPendingLeave({ kind: "route", href: `${url.pathname}${url.search}${url.hash}` });
    };
    document.addEventListener("click", onClickCapture, true);
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = t("You may have unsaved authorization changes.");
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("click", onClickCapture, true);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [dirty, t]);

  const selected = users.find((user) => user.id === selectedId) ?? null;
  function selectUser(userId: string) {
    if (userId === selectedId) return;
    if (dirty) {
      setPendingLeave({ kind: "select", userId });
      return;
    }
    setSelectedId(userId);
  }

  function requestRefresh() {
    if (dirty) {
      setPendingLeave({ kind: "refresh" });
      return;
    }
    void load();
  }

  function confirmLeave() {
    const action = pendingLeave;
    setPendingLeave(null);
    setDirtyParts({ grant: false, books: false, profile: false, guardians: false });
    if (!action) return;
    if (action.kind === "select") {
      setSelectedId(action.userId);
    } else if (action.kind === "refresh") {
      void load();
    } else {
      bypassPopstateRef.current = action.kind === "history";
      router.push(action.href);
    }
  }

  return (
    <div>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4 md:mb-8">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-[var(--muted-foreground)]">{t("Authorization")}</p>
          <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight">{t("Authorization")}</h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("Edit access by account. A student's access is fixed by the account type.")}</p>
        </div>
        <button type="button" onClick={requestRefresh} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--muted-foreground)] hover:bg-[var(--card)] disabled:opacity-50">
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} />{t("Refresh")}
        </button>
      </header>

      {error ? <div className="mb-6 flex items-center justify-between rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-[var(--destructive)]" role="alert"><span>{t("Failed to load users")}</span><button type="button" onClick={requestRefresh} className="font-medium underline">{t("Retry")}</button></div> : null}
      {loading && users.length === 0 ? (
        <div role="status" className="rounded-2xl border border-[var(--border)] bg-[var(--card)] px-6 py-12 text-center text-sm text-[var(--muted-foreground)]">{t("Loading users…")}</div>
      ) : users.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--card)] px-6 py-16 text-center"><UserRound className="mx-auto mb-4 text-[var(--muted-foreground)]" size={28} /><p className="font-serif text-xl font-semibold">{t("No student users yet")}</p><p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("Create a student account before editing authorization.")}</p></div>
      ) : (
        // 手机上名单在上、详情在下；从 md 起才是左 240px 名单、右详情，不然右栏被挤成一条缝。
        // 重读时整块留着、变淡，并且先不让操作：读完编辑器会换成新的，这时改的东西会丢。
        <div inert={loading} aria-busy={loading || undefined} className={cn("grid grid-cols-1 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] transition-opacity md:min-h-[560px] md:grid-cols-[240px_minmax(0,1fr)]", loading && "opacity-60")}>
          <aside className="min-w-0 border-b border-[var(--border)] bg-[var(--background)]/40 p-3 md:border-b-0 md:border-r">
            <h2 className="px-2 py-2 text-xs font-medium uppercase tracking-[0.12em] text-[var(--muted-foreground)]">{t("Student users")}</h2>
            <div className="mt-2 flex gap-2 overflow-x-auto pb-1 md:block md:space-y-1 md:overflow-visible md:pb-0">
              {users.map((user) => (
                <button
                  type="button"
                  key={user.id}
                  onClick={() => selectUser(user.id)}
                  aria-current={user.id === selectedId ? "true" : undefined}
                  className={`shrink-0 rounded-lg px-3 py-2.5 text-left text-sm transition-colors md:w-full md:py-3 ${user.id === selectedId ? "bg-[var(--accent)] font-medium" : "text-[var(--muted-foreground)] hover:bg-[var(--card)] hover:text-[var(--foreground)]"}`}
                >
                  <span className="block max-w-[9rem] truncate md:max-w-none">{user.username}</span>
                  <span className="mt-1 block text-xs">{presetLabel(t, user.preset)}</span>
                </button>
              ))}
            </div>
          </aside>
          <section className="min-w-0 overflow-y-auto p-4 md:p-6">
            {selected ? (
              <>
                <div className="mb-6 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="truncate font-serif text-2xl font-semibold">{selected.username}</h2>
                    <p className="mt-1 text-sm text-[var(--muted-foreground)]">{presetLabel(t, selected.preset)}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-[var(--accent)] px-2.5 py-1 text-xs">{selected.disabled ? t("Disabled") : t("Active")}</span>
                </div>
                {selected.preset === "student" ? (
                  // 学生能用什么由账号类型在服务端定死，没有可分配的东西；这里只说清楚并给出去处。
                  <StudentAccessNote userId={selected.id} />
                ) : (
                  <div className="space-y-4">
                    <GrantEditor key={`grant-${selected.id}-${round}`} userId={selected.id} lockLearningPolicy={selected.preset === "learner"} onDirtyChange={onGrantDirty} />
                    <BookPermissionEditor key={`books-${selected.id}-${round}`} userId={selected.id} onDirtyChange={onBooksDirty} />
                    <GuardianRelationshipsEditor key={`guardians-${selected.id}-${round}`} learnerId={selected.id} learnerUsername={selected.username} users={users} onDirtyChange={onGuardiansDirty} />
                    <LearnerProfileEditor key={`profile-${selected.id}-${round}`} username={selected.username} onDirtyChange={onProfileDirty} />
                  </div>
                )}
              </>
            ) : (
              <p className="py-16 text-center text-sm text-[var(--muted-foreground)]">{t("User not found")}</p>
            )}
          </section>
        </div>
      )}

      <ConfirmDialog open={pendingLeave !== null} title={t("Unsaved changes")} tone="danger" confirmLabel={t("Discard")} busyLabel={t("Discard")} onCancel={() => setPendingLeave(null)} onConfirm={confirmLeave}>
        <p>{t("You may have unsaved authorization changes. Leave this student?")}</p>
      </ConfirmDialog>
    </div>
  );
}

export default function AdminAccessPage() {
  const { t } = useTranslation();
  return <Suspense fallback={<div className="py-16 text-center text-sm text-[var(--muted-foreground)]">{t("Loading authorization")}</div>}><AccessWorkspace /></Suspense>;
}
