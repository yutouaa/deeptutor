"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldCheck, Users, KeyRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { listUsers, type UserRecord } from "@/lib/admin-api";

function registeredAt(value: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("zh-CN");
}

export default function AdminOverviewPage() {
  const { t } = useTranslation();
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setUsers(await listUsers());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Failed to load users"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  const students = users.filter((user) => user.role !== "admin");
  const recent = [...students].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 5);
  const administrator = users.find((user) => user.role === "admin");

  return (
    <div>
      <header className="mb-8 flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-[var(--muted-foreground)]">{t("Administrator")}</p>
          <h1 className="mt-2 font-serif text-3xl font-semibold tracking-tight">{t("Admin overview")}</h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("Manage student accounts and authorization from one desktop workspace.")}</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--muted-foreground)] hover:bg-[var(--card)] hover:text-[var(--foreground)] disabled:opacity-50">
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} />{t("Refresh")}
        </button>
      </header>

      {error ? (
        <div className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive)]" role="alert">
          <span>{t("Failed to load users")}</span>
          <button type="button" onClick={() => void load()} className="font-medium underline">{t("Retry")}</button>
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-8 text-sm text-[var(--muted-foreground)]" role="status">{t("Loading users…")}</div>
      ) : (
        <>
          <section className="grid grid-cols-3 gap-4" aria-label={t("Admin overview") }>
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5">
              <Users size={18} className="mb-5 text-[var(--muted-foreground)]" />
              <p className="text-sm text-[var(--muted-foreground)]">{t("Student users")}</p>
              <p className="mt-2 text-3xl font-semibold tabular-nums">{students.length}</p>
            </div>
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5">
              <ShieldCheck size={18} className="mb-5 text-[var(--muted-foreground)]" />
              <p className="text-sm text-[var(--muted-foreground)]">{t("Administrator status")}</p>
              <p className="mt-2 text-lg font-semibold">{administrator ? t("Active") : t("Not configured")}</p>
              <p className="mt-1 truncate text-xs text-[var(--muted-foreground)]">{administrator?.username ?? t("No administrator")}</p>
            </div>
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5">
              <KeyRound size={18} className="mb-5 text-[var(--muted-foreground)]" />
              <p className="text-sm text-[var(--muted-foreground)]">{t("Authorization")}</p>
              <p className="mt-2 text-lg font-semibold">{t("Edit by student")}</p>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">{t("Use the authorization workspace to edit access.")}</p>
            </div>
          </section>

          <section className="mt-8 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-serif text-xl font-semibold">{t("Recently registered students")}</h2>
                <p className="mt-1 text-sm text-[var(--muted-foreground)]">{t("Calculated from the current user list.")}</p>
              </div>
              <Link href="/admin/users" className="text-sm font-medium text-[var(--primary)] hover:underline">{t("Manage students")}</Link>
            </div>
            {recent.length === 0 ? (
              <p className="mt-6 rounded-xl border border-dashed border-[var(--border)] px-4 py-8 text-center text-sm text-[var(--muted-foreground)]">{t("No student users yet")}</p>
            ) : (
              <div className="mt-5 divide-y divide-[var(--border)]">
                {recent.map((user) => (
                  <div key={user.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                    <span className="font-medium">{user.username}</span>
                    <span className="text-[var(--muted-foreground)]">{registeredAt(user.created_at)}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="mt-6 flex gap-3">
            <Link href="/admin/users" className="rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-medium text-[var(--primary-foreground)]">{t("Open student users")}</Link>
            <Link href="/admin/access" className="rounded-lg border border-[var(--border)] px-4 py-2.5 text-sm font-medium hover:bg-[var(--card)]">{t("Open authorization")}</Link>
          </div>
        </>
      )}
    </div>
  );
}
