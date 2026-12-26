"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, RefreshCw, Search, Trash2, Upload, Users } from "lucide-react";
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
import { notify } from "@/lib/notifications";
import { listCardClass, listGroupClass, SearchField, SelectionBar, ToolbarButton } from "@/components/admin/AdminList";
import { HEADER_BUTTON, HEADER_BUTTON_PRIMARY, SettingsPageHeader } from "@/components/ui/page-kit";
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
import { UsersList } from "@/features/admin-users/UsersList";
import { cn, EmptyState, InlineAlert, Skeleton } from "@/shared/ui";

export default function AdminUsersPage() {
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const lang: Language = normalizeLanguage(i18n.language);
  const [currentUser, setCurrentUser] = useState<string | null>(null);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [enabling, setEnabling] = useState<readonly string[]>([]);
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  // Part of the open editors' keys: Refresh reads the list again and has to read them again too,
  // or the next save writes their old state back. Other reloads leave unsaved edits alone.
  const [editorRound, setEditorRound] = useState(0);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [query, setQuery] = useState("");
  const [selecting, setSelecting] = useState(false);
  const [showBatchDeleteConfirm, setShowBatchDeleteConfirm] = useState(false);
  const [batchDeleteBusy, setBatchDeleteBusy] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<AccountActionTarget | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [resetTarget, setResetTarget] = useState<UserRecord | null>(null);
  const [parentLinkTarget, setParentLinkTarget] = useState<UserRecord | null>(null);

  /** 每个人在服务器上存着的年级，只记改过的（见 `handleSetGrade`）。 */
  const savedGrades = useRef(new Map<string, number | null>());

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const latest = await listUsers();
      savedGrades.current.clear();
      setUsers(latest);
    } catch {
      setError(t("Failed to load users"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  const refresh = useCallback(async () => {
    await load();
    setEditorRound((round) => round + 1);
  }, [load]);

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

  // Later loads keep the list on screen, dimmed: clearing it would drop the search box and the
  // scroll position for the length of one request.
  const firstLoad = loading && users.length === 0;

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

  const stopSelecting = () => {
    selection.clear();
    setSelecting(false);
  };

  // 读不到名单时，搜索和选人也一起收起来：不能对着一份看不见的名单勾选、删除。
  const hasList = studentUsers.length > 0 && !error;
  const searching = query.trim() !== "";
  const disabledCount = studentUsers.filter((user) => user.disabled).length;
  // 还没读到、读不到的时候也占着这一行，页面不会跳。
  const summary =
    firstLoad || error
      ? "\u00a0"
      : searching
        ? t("{{filtered}} of {{total}} users", { filtered: filteredUsers.length, total: studentUsers.length })
        : disabledCount > 0
          ? t("{{count}} users, {{disabled}} disabled", { count: studentUsers.length, disabled: disabledCount })
          : t(studentUsers.length === 1 ? "{{count}} user" : "{{count}} users", { count: studentUsers.length });

  // An expanded account that is gone, or turned out to be an admin, has no panel to show.
  const openUserId = useMemo(() => {
    const expanded = expandedUserId ? users.find((user) => user.id === expandedUserId) : undefined;
    return expanded && expanded.role !== "admin" ? expanded.id : null;
  }, [expandedUserId, users]);

  // The alert stays at the top of the page until the next action; someone further down a long
  // list cannot see it there, so the same words also come up as a toast.
  const reportError = useCallback((message: string) => {
    setActionError(message);
    notify(message, { tone: "error" });
  }, []);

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
      reportError(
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

  // 年级改了就立刻存；存不上就放回服务器上有的那个，不让名单和服务器不一致。连着改几次时请求会叠在
  // 一起，所以「服务器上有的」另外记着，不拿屏幕上还没存好的去顶。
  const handleSetGrade = useCallback(
    async (user: UserRecord, grade: number | null) => {
      setActionError("");
      const saved = savedGrades.current;
      if (!saved.has(user.username)) saved.set(user.username, user.grade ?? null);
      setUsers((prev) => prev.map((u) => (u.username === user.username ? { ...u, grade } : u)));
      try {
        await setStudentGrade(user.username, grade);
        saved.set(user.username, grade);
      } catch (e) {
        const back = saved.get(user.username) ?? null;
        setUsers((prev) =>
          // 屏幕上已经是后来选的另一个了，就不动它。
          prev.map((u) => (u.username === user.username && u.grade === grade ? { ...u, grade: back } : u)),
        );
        reportError(e instanceof Error ? t(e.message) : t("Failed to save the grade"));
      }
    },
    [reportError, t],
  );

  // Restoring an account loses nothing, so it needs no confirmation.
  const handleEnable = useCallback(
    async (user: UserRecord) => {
      setActionError("");
      setEnabling((names) => [...names, user.username]);
      try {
        await setUserDisabled(user.username, false);
        markDisabled(user.username, false);
      } catch (e) {
        reportError(e instanceof Error ? e.message : t("Failed to update the account"));
      } finally {
        setEnabling((names) => names.filter((name) => name !== user.username));
      }
    },
    [markDisabled, reportError, t],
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
      // 都删掉了，选人这件事就做完了；有没删掉的，名字还勾着，留在这里好再试一次。
      if (failed.size === 0) setSelecting(false);
      await load();
      if (failed.size > 0) {
        reportError(
          t("{{count}} users could not be deleted: {{users}}", {
            count: failed.size,
            users: [...failed].join(", "),
          }),
        );
      }
    } catch (e) {
      setShowBatchDeleteConfirm(false);
      reportError(e instanceof Error ? e.message : t("Failed to delete users"));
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
  return (
    <div className="bg-[var(--background)]">
      {/* The padding lets the last row scroll clear of the selection bar. */}
      <div className={cn(selecting && "pb-[calc(6rem+env(safe-area-inset-bottom))]")}>
        <SettingsPageHeader
          title={t("Student users")}
          description={summary}
          actions={
            <>
              <button type="button" className={HEADER_BUTTON} onClick={() => setShowImportDialog(true)}>
                <Upload aria-hidden className="h-3.5 w-3.5" />
                {t("Import users")}
              </button>
              <button type="button" className={HEADER_BUTTON_PRIMARY} onClick={() => setShowCreateDialog(true)}>
                <Plus aria-hidden className="h-3.5 w-3.5" />
                {t("Add user")}
              </button>
            </>
          }
        />

        {actionError && (
          <InlineAlert tone="danger" className="mb-4">
            {actionError}
          </InlineAlert>
        )}

        <div className="mb-4 flex items-center gap-2">
          {hasList && (
            <SearchField
              value={query}
              onChange={setQuery}
              label={t("Search users")}
              placeholder={t("Search users…")}
            />
          )}
          {firstLoad && <Skeleton className="h-9 flex-1 rounded-full sm:max-w-[300px] [@media(hover:none)]:h-11" />}
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <ToolbarButton icon={RefreshCw} spinning={loading} disabled={loading} onClick={() => void refresh()}>
              {t("Refresh")}
            </ToolbarButton>
            {hasList && (
              <ToolbarButton onClick={selecting ? stopSelecting : () => setSelecting(true)}>
                {selecting ? t("Cancel") : t("Select")}
              </ToolbarButton>
            )}
          </div>
        </div>

        {/* While the list is read again its rows may be out of date: dimmed, and not to be acted on. */}
        <div
          inert={loading && !firstLoad}
          aria-busy={loading || undefined}
          className={cn("transition-opacity", loading && !firstLoad && "opacity-60")}
        >
          {firstLoad ? (
            <FirstLoad />
          ) : error ? (
            <InlineAlert tone="danger">{error}</InlineAlert>
          ) : studentUsers.length === 0 ? (
            <EmptyState
              className="dt-panel"
              icon={<Users aria-hidden size={20} strokeWidth={1.5} />}
              title={t("No student users yet")}
              description={t("Create a student account before editing authorization.")}
              action={
                <button type="button" className={HEADER_BUTTON} onClick={() => setShowCreateDialog(true)}>
                  {t("Add user")}
                </button>
              }
            />
          ) : filteredUsers.length === 0 ? (
            <EmptyState
              className="dt-panel"
              icon={<Search aria-hidden size={20} strokeWidth={1.5} />}
              title={t("No users match “{{query}}”", { query: query.trim() })}
              action={
                <button type="button" className={HEADER_BUTTON} onClick={() => setQuery("")}>
                  {t("Clear search")}
                </button>
              }
            />
          ) : (
            <UsersList
              allUsers={users}
              rows={filteredUsers}
              currentUser={currentUser}
              selecting={selecting}
              selected={selection.selectedSet}
              enabling={enabling}
              expandedUserId={openUserId}
              editorRound={editorRound}
              lang={lang}
              onToggleSelect={selection.toggle}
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

        {selecting && hasList && (
          <SelectionBar label={t("{{count}} users selected", { count: selection.selected.length })}>
            <ToolbarButton
              disabled={selectableUsernames.length === 0}
              // 清除的是全部：被搜索挡住、看不见的也不留下。
              onClick={allFilteredSelected ? selection.clear : () => selection.selectMany(selectableUsernames)}
            >
              {allFilteredSelected ? t("Clear selection") : t("Select all")}
            </ToolbarButton>
            <ToolbarButton
              icon={Trash2}
              tone="danger"
              disabled={loading || selection.selected.length === 0}
              onClick={() => setShowBatchDeleteConfirm(true)}
            >
              {t("Delete selected")}
            </ToolbarButton>
          </SelectionBar>
        )}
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

/** 第一次读取时的占位：几片浅底和空卡片，栏数和尺寸跟真的名单一样。 */
function FirstLoad() {
  const { t } = useTranslation();
  return (
    <div role="status" className="grid grid-cols-1 items-start gap-4 min-[720px]:grid-cols-2 min-[1240px]:grid-cols-3">
      <span className="sr-only">{t("Loading users…")}</span>
      {["", "max-[719px]:hidden", "max-[1239px]:hidden"].map((shown) => (
        <div key={shown} className={cn(listGroupClass(), shown)}>
          <div className="flex min-h-11 items-center px-3">
            <Skeleton className="h-3.5 w-12" />
          </div>
          <div className="space-y-2">
            {[0, 1, 2].map((card) => (
              <div key={card} className={cn(listCardClass(), "flex min-h-16 items-center gap-3 px-3 [@media(hover:none)]:min-h-20")}>
                <Skeleton className="h-10 w-10 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3 w-28" />
                  <Skeleton className="h-2.5 w-12" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
