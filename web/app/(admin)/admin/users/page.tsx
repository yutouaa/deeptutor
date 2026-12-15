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
  setStudentGrade,
  setUserDisabled,
  type UserRecord,
} from "@/lib/admin-api";
import { filterUsersByQuery } from "@/lib/admin-users";
import { type Language } from "@/lib/datetime";
import { normalizeLanguage } from "@/i18n/languages";
import { inputClass, SettingsPageHeader } from "@/components/settings/shared";
import { ResetPasswordDialog } from "@/features/student-shell/ResetPasswordDialog";
import {
  AccountActionDialog,
  BatchDeleteDialog,
  type AccountActionTarget,
} from "@/features/admin-users/AccountDialogs";
import { CreateUserDialog } from "@/features/admin-users/CreateUserDialog";
import { ImportUsersDialog } from "@/features/admin-users/ImportUsersDialog";
import { ParentLinkDialog } from "@/features/admin-users/ParentLinkDialog";
import { useUserSelection } from "@/features/admin-users/use-user-selection";
import { UsersTable } from "@/features/admin-users/UsersTable";
import { Button, cn, EmptyState, InlineAlert, Skeleton } from "@/shared/ui";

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
  const [parentLinkTarget, setParentLinkTarget] = useState<UserRecord | null>(null);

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

  // 年级改了就立刻存；存不上就把原来的年级放回去，不让下拉框和服务器不一致。
  const handleSetGrade = useCallback(
    async (user: UserRecord, grade: number | null) => {
      setActionError("");
      const before = user.grade ?? null;
      setUsers((prev) => prev.map((u) => (u.username === user.username ? { ...u, grade } : u)));
      try {
        await setStudentGrade(user.username, grade);
      } catch (e) {
        setUsers((prev) => prev.map((u) => (u.username === user.username ? { ...u, grade: before } : u)));
        setActionError(e instanceof Error ? t(e.message) : t("Failed to save the grade"));
      }
    },
    [t],
  );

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
        <SettingsPageHeader
          title={t("User Management")}
          description={t("Manage registered accounts")}
          actions={
            <>
              <Button
                variant="secondary"
                size="sm"
                icon={<UserPlus aria-hidden size={14} />}
                onClick={() => setShowCreateDialog(true)}
              >
                {t("Add user")}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={<Upload aria-hidden size={14} />}
                onClick={() => setShowImportDialog(true)}
              >
                {t("Import users")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={<RefreshCw aria-hidden size={14} className={loading ? "animate-spin" : ""} />}
                onClick={load}
                disabled={loading}
              >
                {t("Refresh")}
              </Button>
            </>
          }
        />

        {actionError && (
          <InlineAlert tone="danger" className="mb-4">
            {actionError}
          </InlineAlert>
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
                className={cn(inputClass, "pl-9")}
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
              <Button variant="ghost" size="sm" onClick={selection.clear}>
                {t("Clear selection")}
              </Button>
              <Button
                variant="danger"
                size="sm"
                icon={<Trash2 aria-hidden size={14} />}
                onClick={() => setShowBatchDeleteConfirm(true)}
              >
                {t("Delete selected")}
              </Button>
            </div>
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
          {loading ? (
            <div className="divide-y divide-[var(--border)]" role="status">
              <span className="sr-only">{t("Loading users…")}</span>
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex items-center gap-3 px-5 py-4">
                  <Skeleton className="h-8 w-8 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3 w-36" />
                    <Skeleton className="h-2.5 w-24" />
                  </div>
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="p-4">
              <InlineAlert tone="danger">{error}</InlineAlert>
            </div>
          ) : studentUsers.length === 0 ? (
            <EmptyState
              icon={<Users aria-hidden size={20} strokeWidth={1.5} />}
              title={t("No student users yet")}
              description={t("Create a student account before editing authorization.")}
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<UserPlus aria-hidden size={14} />}
                  onClick={() => setShowCreateDialog(true)}
                >
                  {t("Add user")}
                </Button>
              }
            />
          ) : filteredUsers.length === 0 ? (
            <EmptyState
              icon={<Search aria-hidden size={20} strokeWidth={1.5} />}
              title={t("No users match “{{query}}”", { query: query.trim() })}
              action={
                <Button variant="secondary" size="sm" onClick={() => setQuery("")}>
                  {t("Clear search")}
                </Button>
              }
            />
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
              onSetGrade={handleSetGrade}
              onResetPassword={setResetTarget}
              onParentLink={setParentLinkTarget}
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

      {parentLinkTarget && (
        <ParentLinkDialog
          key={parentLinkTarget.username}
          user={parentLinkTarget}
          lang={lang}
          onClose={() => setParentLinkTarget(null)}
        />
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
