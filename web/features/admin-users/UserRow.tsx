"use client";

import Link from "next/link";
import { memo } from "react";
import { CreditCard, KeyRound, Link2, SlidersHorizontal, Trash2, UserCheck, UserX } from "lucide-react";
import { useTranslation } from "react-i18next";
import { UserAvatar } from "@/components/UserAvatar";
import { studentDataPath } from "@/features/admin-data/model";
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
 * On an upright tablet a card is two lines: name, grade and status, then the date on the left
 * and the buttons on the right. Date and buttons share one grid area so that the buttons do
 * not stretch the columns of the first line.
 */
const SECOND_LINE = "sm:max-lg:col-start-2 sm:max-lg:col-end-5 sm:max-lg:row-start-2";
/** 「授权摘要」「注册时间」只在用鼠标的宽屏上单独占一列；1280 以下、以及平板横着拿时收到名字下面。 */
export const WIDE_COLUMN = "lg:max-xl:hidden [@media(hover:none)]:lg:hidden";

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
  const joined = formatJoinedDate(user.created_at, lang);
  const summary = isStudent
    ? t("Fixed by account type")
    : user.book_permission
      ? t("Configured")
      : t("Not configured");

  return (
    <tr
      className={`group transition-colors hover:bg-background/50 max-lg:grid max-lg:grid-cols-[auto_minmax(0,1fr)_auto] max-lg:items-center max-lg:gap-x-3 max-lg:gap-y-2 max-lg:px-4 max-lg:py-3 sm:max-lg:grid-cols-[auto_minmax(0,1fr)_auto_auto] ${user.disabled ? "opacity-60" : ""}`}
    >
      <td className="px-5 py-3.5 max-lg:p-0 lg:max-xl:pr-3">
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
      <td className="px-5 py-3 max-lg:min-w-0 max-lg:p-0 lg:max-xl:w-full lg:max-xl:px-3 [@media(hover:none)]:lg:w-full">
        <div className="flex items-center gap-3 lg:max-xl:min-w-[8.5rem] [@media(hover:none)]:lg:min-w-[8.5rem]">
          <UserAvatar username={user.username} userId={user.id} avatar={user.avatar} role={user.role} size={32} />
          <span className="min-w-0">
            {/* 名字是分清两行的唯一依据，长了就换行，不截断。 */}
            <span className="block break-words font-medium text-[var(--foreground)] lg:max-xl:[overflow-wrap:anywhere] [@media(hover:none)]:lg:[overflow-wrap:anywhere]">
              {user.id && user.role !== "admin" ? (
                <Link
                  href={studentDataPath(user.id)}
                  className="hover:underline [@media(hover:none)]:-my-3 [@media(hover:none)]:inline-block [@media(hover:none)]:py-3"
                >
                  {user.username}
                </Link>
              ) : (
                user.username
              )}
              {isSelf && <span className="ml-2 text-xs font-normal text-[var(--muted-foreground)]">{t("(you)")}</span>}
            </span>
            <span className="hidden text-[11px] text-[var(--muted-foreground)] sm:max-xl:block [@media(hover:none)]:lg:block">
              {[user.preset && presetLabel(t, user.preset), !isStudent && summary].filter(Boolean).join(" · ")}
              <span className="max-lg:hidden">
                {user.preset || !isStudent ? " · " : ""}
                {t("Joined")} <span className="whitespace-nowrap">{joined}</span>
              </span>
            </span>
          </span>
        </div>
      </td>
      <td className="px-5 py-3 max-lg:p-0 sm:max-lg:col-start-4 sm:max-lg:row-start-1 lg:max-xl:px-3">
        <span
          className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${user.disabled ? "bg-[var(--muted)] text-[var(--muted-foreground)]" : "bg-[var(--accent)] text-[var(--foreground)]"}`}
        >
          {user.disabled ? t("Account disabled") : t("Active")}
        </span>
      </td>
      <td
        className={`px-5 py-3 max-lg:col-span-3 max-lg:p-0 sm:max-lg:hidden ${WIDE_COLUMN} ${isStudent ? "max-lg:hidden" : ""}`}
      >
        <span className="inline-flex rounded-full bg-[var(--muted)]/50 px-2.5 py-0.5 text-xs font-medium text-[var(--muted-foreground)]">
          {summary}
        </span>
        {user.preset && (
          <span className="mt-1 block text-[11px] text-[var(--muted-foreground)]">
            {t("Preset: {{preset}}", { preset: presetLabel(t, user.preset) })}
          </span>
        )}
      </td>
      <td
        className={`px-5 py-3 max-lg:col-span-3 max-lg:p-0 sm:max-lg:col-span-1 sm:max-lg:col-start-3 sm:max-lg:row-start-1 lg:max-xl:px-3 ${isStudent ? "" : "max-lg:hidden"}`}
      >
        {isStudent ? (
          <label className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
            <span className="shrink-0 lg:hidden">{t("Grade")}</span>
            <GradeSelect
              value={user.grade}
              onChange={(grade) => onSetGrade(user, grade)}
              aria-label={t("Grade of {{username}}", { username: user.username })}
              className="min-h-9 w-full max-w-[9.5rem] rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 text-sm text-[var(--foreground)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] max-sm:max-w-none sm:max-lg:w-32 lg:max-xl:min-w-[7.5rem] [@media(hover:none)]:min-h-11 [@media(hover:none)]:lg:min-w-[7.5rem]"
            />
          </label>
        ) : (
          <span className="text-xs text-[var(--muted-foreground)] max-lg:hidden">—</span>
        )}
      </td>
      <td
        className={`px-5 py-3.5 text-[var(--muted-foreground)] max-lg:col-span-3 max-lg:p-0 max-lg:text-xs ${SECOND_LINE} sm:max-lg:justify-self-start ${WIDE_COLUMN}`}
      >
        <span className="lg:hidden">{t("Joined")}: </span>
        {joined}
      </td>
      <td
        className={`px-5 py-3.5 max-lg:col-span-3 max-lg:p-0 ${SECOND_LINE} sm:max-lg:max-w-[calc(100%-9.5rem)] sm:max-lg:justify-self-end lg:max-xl:pl-3`}
      >
        <div className="flex items-center justify-end gap-1.5 max-lg:flex-wrap max-lg:gap-2 max-sm:justify-start sm:max-lg:gap-1.5 [@media(hover:none)]:lg:gap-0">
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
