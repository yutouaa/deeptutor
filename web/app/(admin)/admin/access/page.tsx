"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { RefreshCw, UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { listUsers, type UserRecord } from "@/lib/admin-api";
import { GrantEditor } from "@/features/multi-user/components/GrantEditor";
import { BookPermissionEditor } from "@/features/multi-user/components/BookPermissionEditor";
import { LearnerProfileEditor } from "@/features/multi-user/components/LearnerProfileEditor";
import { GuardianRelationshipsEditor } from "@/features/multi-user/components/GuardianRelationshipsEditor";

function AccessWorkspace() {
  const { t } = useTranslation();
  const params = useSearchParams();
  const [users, setUsers] = useState<UserRecord[]>([]);
  const requestedId = params.get("user");
  const [selectedId, setSelectedId] = useState<string | null>(requestedId);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const next = (await listUsers()).filter((user) => user.role !== "admin");
      setUsers(next);
      setSelectedId((current) => {
        if (requestedId) return next.some((user) => user.id === requestedId) ? requestedId : null;
        return current && next.some((user) => user.id === current) ? current : next[0]?.id ?? null;
      });
      setDirty(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("Failed to load users")); }
    finally { setLoading(false); }
  }, [requestedId, t]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = t("You may have unsaved authorization changes.");
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty, t]);

  const selected = users.find((user) => user.id === selectedId) ?? null;
  function selectUser(id: string) {
    if (id === selectedId) return;
    if (dirty && !window.confirm(t("You may have unsaved authorization changes. Leave this student?"))) return;
    setSelectedId(id);
    setDirty(false);
  }

  return (
    <div>
      <header className="mb-8 flex items-start justify-between gap-4"><div><p className="text-xs font-medium uppercase tracking-[0.14em] text-[var(--muted-foreground)]">{t("Authorization")}</p><h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight">{t("Authorization")}</h1><p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("Edit access by student account.")}</p></div><button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--muted-foreground)] hover:bg-[var(--card)] disabled:opacity-50"><RefreshCw size={15} className={loading ? "animate-spin" : ""} />{t("Refresh")}</button></header>
      {error ? <div className="mb-6 flex items-center justify-between rounded-xl border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive)]" role="alert"><span>{t("Failed to load users")}</span><button type="button" onClick={() => void load()} className="font-medium underline">{t("Retry")}</button></div> : null}
      {loading ? <div role="status" className="rounded-2xl border border-[var(--border)] bg-[var(--card)] px-6 py-12 text-center text-sm text-[var(--muted-foreground)]">{t("Loading users…")}</div> : users.length === 0 ? <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--card)] px-6 py-16 text-center"><UserRound className="mx-auto mb-4 text-[var(--muted-foreground)]" size={28} /><p className="font-serif text-xl font-semibold">{t("No student users yet")}</p><p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("Create a student account before editing authorization.")}</p></div> : <div className="grid min-h-[560px] grid-cols-[240px_minmax(0,1fr)] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)]"><aside className="border-r border-[var(--border)] bg-[var(--background)]/40 p-3"><h2 className="px-2 py-2 text-xs font-medium uppercase tracking-[0.12em] text-[var(--muted-foreground)]">{t("Student users")}</h2><div className="mt-2 space-y-1">{users.map((user) => <button type="button" key={user.id} onClick={() => selectUser(user.id)} className={`w-full rounded-lg px-3 py-3 text-left text-sm transition-colors ${user.id === selectedId ? "bg-[var(--accent)] font-medium" : "text-[var(--muted-foreground)] hover:bg-[var(--card)] hover:text-[var(--foreground)]"}`}><span className="block truncate">{user.username}</span><span className="mt-1 block text-xs opacity-70">{t("Student user")}</span></button>)}</div></aside><section className="min-w-0 overflow-y-auto p-6">{selected ? <><div className="mb-6 flex items-start justify-between gap-4"><div><h2 className="font-serif text-2xl font-semibold">{selected.username}</h2><p className="mt-1 text-sm text-[var(--muted-foreground)]">{t("Student user")}</p></div><span className="rounded-full bg-[var(--accent)] px-2.5 py-1 text-xs">{selected.disabled ? t("Disabled") : t("Active")}</span></div><div className="space-y-4" onInputCapture={() => setDirty(true)} onChangeCapture={() => setDirty(true)}><GrantEditor key={`grant-${selected.id}`} userId={selected.id} lockLearningPolicy={selected.preset === "learner"} /><BookPermissionEditor key={`books-${selected.id}`} userId={selected.id} /><GuardianRelationshipsEditor key={`guardians-${selected.id}`} learnerId={selected.id} learnerUsername={selected.username} users={users} /><LearnerProfileEditor key={`profile-${selected.id}`} username={selected.username} /></div></> : <p className="py-16 text-center text-sm text-[var(--muted-foreground)]">{t("User not found")}</p>}</section></div>}
    </div>
  );
}

export default function AdminAccessPage() {
  const { t } = useTranslation();
  return <Suspense fallback={<div className="py-16 text-center text-sm text-[var(--muted-foreground)]">{t("Loading authorization")}</div>}><AccessWorkspace /></Suspense>;
}
