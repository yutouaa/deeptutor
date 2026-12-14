"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Search, Trash2, Upload, UserPlus, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { fetchAuthStatus } from "@/lib/auth";
import {
  deleteUser,
  deleteUsers,
  listUsers,
  setUserDisabled,
  type UserRecord,
} from "@/lib/admin-api";
import { filterUsersByQuery } from "@/lib/admin-users";
import { type Language } from "@/lib/datetime";
import { normalizeLanguage } from "@/i18n/languages";
import { ResetPasswordDialog } from "@/features/student-shell/ResetPasswordDialog";
import {
  AccountActionDialog,
  BatchDeleteDialog,
  type AccountActionTarget,
} from "@/features/admin-users/AccountDialogs";
import { CreateUserDialog } from "@/features/admin-users/CreateUserDialog";
import { ImportUsersDialog } from "@/features/admin-users/ImportUsersDialog";
import { useUserSelection } from "@/features/admin-users/use-user-selection";
import { UsersTable } from "@/features/admin-users/UsersTable";

const HEADER_BUTTON =
  "flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--foreground)] transition-colors hover:bg-[var(--card)]";

export default function AdminUsersPage() {
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const lang: Language = normalizeLanguage(i18n.language);
  const [currentUser, setCurrentUser] = useState<string | null>(null);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [query, setQuery] = useState("");
  const [showBatchDeleteConfirm, setShowBatchDeleteConfirm] = useState(false);
  const [batchDeleteBusy, setBatchDeleteBusy] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<AccountActionTarget | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [resetTarget, setResetTarget] = useState<UserRecord | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setUsers(await listUsers());
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Failed to load users"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    let live = true;
    void fetchAuthStatus().then((status) => {
      if (!live) return;
      if (!status?.authenticated) {
        router.replace("/login");
        return;
      }
      if (status.role !== "admin") {
        router.replace("/");
        return;
      }
      setCurrentUser(status.username ?? null);
      void load();
    });
    return () => {
      live = false;
    };
  }, [router, load]);

  const studentUsers = useMemo(() => users.filter((user) => user.role !== "admin"), [users]);
  const usernames = useMemo(() => users.map((user) => user.username), [users]);
  const filteredUsers = useMemo(() => filterUsersByQuery(studentUsers, query), [studentUsers, query]);
  const selection = useUserSelection(usernames);
  const selectableUsernames = useMemo(
    () => filteredUsers.filter((user) => user.username !== currentUser).map((user) => user.username),
    [filteredUsers, currentUser],
  );
  const allFilteredSelected =
    selectableUsernames.length > 0 && selectableUsernames.every((username) => selection.selectedSet.has(username));
  const normalizedQuery = query.trim().toLowerCase();

  // An expanded account that is gone, or turned out to be an admin, has no panel to show.
  const openUserId = useMemo(() => {
    const expanded = expandedUserId ? users.find((user) => user.id === expandedUserId) : undefined;
    return expanded && expanded.role !== "admin" ? expanded.id : null;
  }, [expandedUserId, users]);

  const markDisabled = useCallback((username: string, disabled: boolean) => {
    setUsers((prev) => prev.map((u) => (u.username === username ? { ...u, disabled } : u)));
  }, []);

  async function handleConfirmAction() {
    if (!confirmTarget || confirmBusy) return;
    const { kind, user } = confirmTarget;
    setConfirmBusy(true);
    setActionError("");
    try {
      if (kind === "delete") {
        await deleteUser(user.username);
        setUsers((prev) => prev.filter((u) => u.username !== user.username));
      } else {
        await setUserDisabled(user.username, true);
        markDisabled(user.username, true);
      }
      setConfirmTarget(null);
    } catch (e) {
      setConfirmTarget(null);
      setActionError(
        e instanceof Error
          ? t(e.message)
          : kind === "delete"
            ? t("Failed to delete user")
            : t("Failed to update the account"),
      );
      // A student's account is switched off before their data is removed, so a failed delete
      // can still have changed it; show the list as the server has it now.
      if (kind === "delete") void load();
    } finally {
      setConfirmBusy(false);
    }
  }

  // Restoring an account loses nothing, so it needs no confirmation.
  const handleEnable = useCallback(
    async (user: UserRecord) => {
      setActionError("");
      try {
        await setUserDisabled(user.username, false);
        markDisabled(user.username, false);
      } catch (e) {
        setActionError(e instanceof Error ? e.message : t("Failed to update the account"));
      }
    },
    [markDisabled, t],
  );

  async function handleBatchDeleteConfirm() {
    if (batchDeleteBusy || selection.selected.length === 0) return;
    setBatchDeleteBusy(true);
    setActionError("");
    try {
      const result = await deleteUsers(selection.selected);
      const failed = new Set(result.results.filter((item) => !item.ok).map((item) => item.username));
      selection.keepOnly(failed);
      setShowBatchDeleteConfirm(false);
      await load();
      if (failed.size > 0) {
        setActionError(
          t("{{count}} users could not be deleted: {{users}}", {
            count: failed.size,
            users: [...failed].join(", "),
          }),
        );
      }
    } catch (e) {
      setShowBatchDeleteConfirm(false);
      setActionError(e instanceof Error ? e.message : t("Failed to delete users"));
    } finally {
      setBatchDeleteBusy(false);
    }
  }

  // Stable handlers: the rows are memoised, so a new function each render would redraw them all.
  const toggleExpand = useCallback(
    (userId: string) => setExpandedUserId((current) => (current === userId ? null : userId)),
    [],
  );
  const askDisable = useCallback((user: UserRecord) => setConfirmTarget({ kind: "disable", user }), []);
  const askDelete = useCallback((user: UserRecord) => setConfirmTarget({ kind: "delete", user }), []);
  const { toggle: toggleSelected, setMany: setManySelected } = selection;
  const toggleAll = useCallback(
    () => setManySelected(selectableUsernames, !allFilteredSelected),
    [setManySelected, selectableUsernames, allFilteredSelected],
  );

  return (
    <div className="bg-[var(--background)]">
      <div className="mx-auto max-w-5xl">
        {/* Header */}
        <div className="mb-6 md:mb-8">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="min-w-0">
              <h1 className="font-serif text-xl font-semibold text-[var(--foreground)]">{t("User Management")}</h1>
              <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">{t("Manage registered accounts")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setShowCreateDialog(true)} className={HEADER_BUTTON}>
                <UserPlus size={14} />
                {t("Add user")}
              </button>
              <button type="button" onClick={() => setShowImportDialog(true)} className={HEADER_BUTTON}>
                <Upload size={14} />
                {t("Import users")}
              </button>
              <button
                type="button"
                onClick={load}
                disabled={loading}
                className={`${HEADER_BUTTON} !text-[var(--muted-foreground)] hover:!text-[var(--foreground)] disabled:opacity-50`}
              >
                <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
                {t("Refresh")}
              </button>
            </div>
          </div>
        </div>

        {actionError && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400"
          >
            {actionError}
          </div>
        )}

        {!loading && !error && studentUsers.length > 0 && (
          <div className="mb-4 flex items-center gap-3">
            <div className="relative flex-1">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]"
              />
              <input
                type="search"
                name="search"
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("Search users…")}
                aria-label={t("Search users")}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--card)] py-2 pl-9 pr-3 text-sm
                           text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/70
                           outline-none focus:border-[var(--ring)] transition-colors"
              />
            </div>
            <span className="shrink-0 text-xs text-[var(--muted-foreground)]">
              {normalizedQuery
                ? t("{{filtered}} of {{total}}", {
                    filtered: filteredUsers.length,
                    total: studentUsers.length,
                  })
                : t(studentUsers.length === 1 ? "{{count}} user" : "{{count}} users", {
                    count: studentUsers.length,
                  })}
            </span>
          </div>
        )}

        {!loading && !error && selection.selected.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-3">
            <span className="text-sm text-[var(--muted-foreground)]">
              {t("{{count}} users selected", { count: selection.selected.length })}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={selection.clear}
                className="rounded-lg px-3 py-1.5 text-sm text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]"
              >
                {t("Clear selection")}
              </button>
              <button
                type="button"
                onClick={() => setShowBatchDeleteConfirm(true)}
                className="flex items-center gap-1.5 rounded-lg border border-red-500/40 px-3 py-1.5 text-sm text-red-600 transition-colors hover:bg-red-500/10 dark:text-red-400"
              >
                <Trash2 size={14} />
                {t("Delete selected")}
              </button>
            </div>
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
          {loading ? (
            <div className="divide-y divide-[var(--border)]" role="status">
              <span className="sr-only">{t("Loading users…")}</span>
              {[0, 1, 2].map((row) => (
                <div key={row} aria-hidden className="flex animate-pulse items-center gap-3 px-5 py-4">
                  <div className="h-8 w-8 rounded-full bg-[var(--muted)]/60" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-36 rounded bg-[var(--muted)]/60" />
                    <div className="h-2.5 w-24 rounded bg-[var(--muted)]/40" />
                  </div>
                  <div className="h-5 w-16 rounded-full bg-[var(--muted)]/40" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div role="alert" className="flex items-center justify-center py-16 text-sm text-red-500">
              {error}
            </div>
          ) : studentUsers.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <Users size={28} strokeWidth={1.5} className="text-[var(--muted-foreground)]/50" />
              <p className="mt-3 text-sm font-medium text-[var(--foreground)]">{t("No student users yet")}</p>
              <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                {t("Create a student account before editing authorization.")}
              </p>
              <button
                type="button"
                onClick={() => setShowCreateDialog(true)}
                className={`mt-4 ${HEADER_BUTTON} hover:!bg-[var(--background)]/60`}
              >
                <UserPlus size={14} />
                {t("Add user")}
              </button>
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <Search size={28} strokeWidth={1.5} className="text-[var(--muted-foreground)]/50" />
              <p className="mt-3 text-sm font-medium text-[var(--foreground)]">
                {t("No users match “{{query}}”", { query: query.trim() })}
              </p>
              <button
                type="button"
                onClick={() => setQuery("")}
                className="mt-4 rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--muted-foreground)]
                           transition-colors hover:bg-[var(--background)]/60 hover:text-[var(--foreground)]"
              >
                {t("Clear search")}
              </button>
            </div>
          ) : (
            <UsersTable
              allUsers={users}
              rows={filteredUsers}
              currentUser={currentUser}
              selected={selection.selectedSet}
              expandedUserId={openUserId}
              allSelected={allFilteredSelected}
              selectionDisabled={selectableUsernames.length === 0}
              lang={lang}
              onToggleAll={toggleAll}
              onToggleSelect={toggleSelected}
              onToggleExpand={toggleExpand}
              onResetPassword={setResetTarget}
              onEnable={handleEnable}
              onDisable={askDisable}
              onDelete={askDelete}
            />
          )}
        </div>

        <p className="mt-8 text-center text-xs text-[var(--muted-foreground)]">{t("DeepTutor Admin · User Management")}</p>
      </div>

      <AccountActionDialog
        target={confirmTarget}
        busy={confirmBusy}
        lang={lang}
        onConfirm={handleConfirmAction}
        onCancel={() => setConfirmTarget(null)}
      />

      {resetTarget && (
        <ResetPasswordDialog key={resetTarget.username} user={resetTarget} onClose={() => setResetTarget(null)} />
      )}

      <BatchDeleteDialog
        open={showBatchDeleteConfirm}
        usernames={selection.selected}
        busy={batchDeleteBusy}
        onConfirm={handleBatchDeleteConfirm}
        onCancel={() => setShowBatchDeleteConfirm(false)}
      />

      {showCreateDialog && <CreateUserDialog onClose={() => setShowCreateDialog(false)} onCreated={load} />}
      {showImportDialog && <ImportUsersDialog onClose={() => setShowImportDialog(false)} onImported={load} />}
    </div>
  );
}
