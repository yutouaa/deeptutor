"use client";

import { memo } from "react";
import { CreditCard, KeyRound, Link2, SlidersHorizontal, Trash2, UserCheck, UserX } from "lucide-react";
import { useTranslation } from "react-i18next";
import { UserAvatar } from "@/components/UserAvatar";
import { GradeSelect } from "@/features/student-shell/GradeSelect";
import { studentPlanPath } from "@/features/student-shell/invite";
import type { UserRecord } from "@/lib/admin-api";
import type { Language } from "@/lib/datetime";
import { formatJoinedDate } from "./format-date";
import { presetLabel } from "./preset-label";
import { RowAction } from "./RowAction";

export interface UserRowProps {
  user: UserRecord;
  isSelf: boolean;
  selected: boolean;
  /** The request to switch this account back on is still running. */
  enabling: boolean;
  lang: Language;
  onToggleSelect: (username: string) => void;
  onToggleExpand: (userId: string) => void;
  onSetGrade: (user: UserRecord, grade: number | null) => void;
  onResetPassword: (user: UserRecord) => void;
  onParentLink: (user: UserRecord) => void;
  onEnable: (user: UserRecord) => void;
  onDisable: (user: UserRecord) => void;
  onDelete: (user: UserRecord) => void;
}

/**
 * One account in the list. Memoised: the page holds search text, dialogs and the selection,
 * and none of those should re-render every row on each keystroke.
 */
export const UserRow = memo(function UserRow({
  user,
  isSelf,
  selected,
  enabling,
  lang,
  onToggleSelect,
  onToggleExpand,
  onSetGrade,
  onResetPassword,
  onParentLink,
  onEnable,
  onDisable,
  onDelete,
}: UserRowProps) {
  const { t } = useTranslation();
  const isStudent = user.preset === "student";
  // A student's access is fixed by the account type; there is nothing to assign.
  const canManageAssignments = Boolean(user.id) && !isStudent;

  return (
    <tr
      className={`group transition-colors hover:bg-background/50 max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)_auto] max-md:items-center max-md:gap-x-3 max-md:gap-y-2 max-md:px-4 max-md:py-3 ${user.disabled ? "opacity-60" : ""}`}
    >
      <td className="px-5 py-3.5 max-md:p-0">
        {/* The label pads the 16 px box out to a thumb-sized target. */}
        <label className="-m-2 inline-flex cursor-pointer p-2">
          <input
            type="checkbox"
            checked={selected}
            disabled={isSelf}
            onChange={() => onToggleSelect(user.username)}
            aria-label={t("Select {{username}}", { username: user.username })}
            className="h-4 w-4 rounded border-[var(--border)] accent-[var(--foreground)] disabled:opacity-30"
          />
        </label>
      </td>
      <td className="px-5 py-3 max-md:min-w-0 max-md:p-0">
        <div className="flex items-center gap-3">
          <UserAvatar username={user.username} userId={user.id} avatar={user.avatar} role={user.role} size={32} />
          <span className="min-w-0 truncate font-medium text-[var(--foreground)]">
            {user.username}
            {isSelf && <span className="ml-2 text-xs font-normal text-[var(--muted-foreground)]">{t("(you)")}</span>}
          </span>
        </div>
      </td>
      <td className="px-5 py-3 max-md:p-0">
        <span
          className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${user.disabled ? "bg-[var(--muted)] text-[var(--muted-foreground)]" : "bg-[var(--accent)] text-[var(--foreground)]"}`}
        >
          {user.disabled ? t("Account disabled") : t("Active")}
        </span>
      </td>
      <td className={`px-5 py-3 max-md:col-span-3 max-md:p-0 ${isStudent ? "max-md:hidden" : ""}`}>
        <span className="inline-flex rounded-full bg-[var(--muted)]/50 px-2.5 py-0.5 text-xs font-medium text-[var(--muted-foreground)]">
          {isStudent ? t("Fixed by account type") : user.book_permission ? t("Configured") : t("Not configured")}
        </span>
        {user.preset && (
          <span className="mt-1 block text-[11px] text-[var(--muted-foreground)]">
            {t("Preset: {{preset}}", { preset: presetLabel(t, user.preset) })}
          </span>
        )}
      </td>
      <td className="px-5 py-3 max-md:col-span-3 max-md:p-0">
        {isStudent ? (
          <label className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
            <span className="md:hidden">{t("Grade")}</span>
            <GradeSelect
              value={user.grade}
              onChange={(grade) => onSetGrade(user, grade)}
              aria-label={t("Grade of {{username}}", { username: user.username })}
              className="min-h-9 w-full max-w-[9.5rem] rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 text-sm text-[var(--foreground)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] max-md:max-w-none"
            />
          </label>
        ) : (
          <span className="text-xs text-[var(--muted-foreground)] max-md:hidden">—</span>
        )}
      </td>
      <td className="px-5 py-3.5 text-[var(--muted-foreground)] max-md:col-span-3 max-md:p-0 max-md:text-xs">
        <span className="md:hidden">{t("Joined")}: </span>
        {formatJoinedDate(user.created_at, lang)}
      </td>
      <td className="px-5 py-3.5 max-md:col-span-3 max-md:p-0">
        <div className="flex items-center justify-end gap-1.5 max-md:flex-wrap max-md:justify-start max-md:gap-2">
          {isStudent && (
            <RowAction
              href={studentPlanPath(user.id)}
              label={t("Set up a plan")}
              text={t("Set up a plan")}
              icon={<CreditCard size={15} />}
            />
          )}
          {isStudent && (
            <RowAction
              onClick={() => onParentLink(user)}
              label={t("Parent link of {{username}}", { username: user.username })}
              text={t("Parent link")}
              icon={<Link2 size={15} />}
            />
          )}
          {canManageAssignments && (
            <RowAction
              onClick={() => onToggleExpand(user.id)}
              label={t("Manage assignments")}
              text={t("Manage assignments")}
              icon={<SlidersHorizontal size={15} />}
            />
          )}
          <RowAction
            onClick={() => onResetPassword(user)}
            label={t("Reset password for {{username}}", { username: user.username })}
            text={t("Reset password")}
            icon={<KeyRound size={15} />}
          />
          {!isSelf && (
            <RowAction
              onClick={() => (user.disabled ? onEnable(user) : onDisable(user))}
              busy={enabling}
              label={
                user.disabled
                  ? t("Enable {{username}}", { username: user.username })
                  : t("Disable {{username}}", { username: user.username })
              }
              text={user.disabled ? t("Enable") : t("Disable")}
              icon={user.disabled ? <UserCheck size={15} /> : <UserX size={15} />}
            />
          )}
          <RowAction
            onClick={() => onDelete(user)}
            disabled={isSelf}
            tone="danger"
            label={isSelf ? t("Cannot delete your own account") : t("Delete {{username}}", { username: user.username })}
            text={t("Delete")}
            icon={<Trash2 size={15} />}
          />
        </div>
      </td>
    </tr>
  );
});
