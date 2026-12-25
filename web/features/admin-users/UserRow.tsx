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
import { cn } from "@/shared/ui";
import { formatJoinedDate } from "./format-date";
import { presetLabel } from "./preset-label";
import { RowActions, type RowActionSpec } from "./RowActions";

export interface UserRowProps {
  user: UserRecord;
  isSelf: boolean;
  selected: boolean;
  /** The request to switch this account back on is still running. */
  enabling: boolean;
  lang: Language;
  /** 操作收成一个「⋯」（见 `COMPACT_ACTIONS`）。 */
  compact: boolean;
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
 * 用鼠标的宽屏（1280 起）才放得下的两列：状态、授权摘要。别的地方账号类型写在名字下面，状态只在
 * 停用时写在它旁边。
 */
export const WIDE_COLUMN = "hidden xl:[@media(hover:hover)]:table-cell";
const NOT_WIDE = "xl:[@media(hover:hover)]:hidden";
/** 注册时间：手机上不列，点「停用」「删除」时的确认框里有。 */
export const JOINED_COLUMN = "max-sm:hidden";
/** 单元格的留白，手机上窄一点。 */
export const CELL = "px-1.5 md:px-4 xl:px-5";
/** 年级平时就是一个字和紧跟着的小箭头，不画框：一列框会盖过名字。手机上字号是 16px，颜色退一步。 */
const QUIET_SELECT =
  "dt-select [field-sizing:content] max-sm:text-[var(--muted-foreground)] -ml-2.5 min-h-9 cursor-pointer appearance-none rounded-lg border-0 bg-transparent bg-[position:right_0.5rem_center] pl-2.5 pr-7 text-sm text-[var(--foreground)] outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-[var(--ring)] [@media(hover:none)]:min-h-11";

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
  compact,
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

  const chip =
    "inline-flex shrink-0 whitespace-nowrap rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-[var(--foreground)]";

  const actions: RowActionSpec[] = [
    ...(isStudent
      ? [
          { text: t("Set up a plan"), label: t("Set up a plan"), icon: CreditCard, href: studentPlanPath(user.id) },
          {
            text: t("Parent link"),
            label: t("Parent link of {{username}}", { username: user.username }),
            icon: Link2,
            onSelect: () => onParentLink(user),
          },
        ]
      : []),
    ...(canManageAssignments
      ? [
          {
            text: t("Manage assignments"),
            label: t("Manage assignments"),
            icon: SlidersHorizontal,
            onSelect: () => onToggleExpand(user.id),
          },
        ]
      : []),
    {
      text: t("Reset password"),
      label: t("Reset password for {{username}}", { username: user.username }),
      icon: KeyRound,
      onSelect: () => onResetPassword(user),
    },
    ...(isSelf
      ? []
      : [
          user.disabled
            ? {
                text: t("Enable"),
                label: t("Enable {{username}}", { username: user.username }),
                icon: UserCheck,
                onSelect: () => onEnable(user),
                busy: enabling,
              }
            : {
                text: t("Disable"),
                label: t("Disable {{username}}", { username: user.username }),
                icon: UserX,
                onSelect: () => onDisable(user),
              },
        ]),
    {
      text: t("Delete"),
      label: isSelf ? t("Cannot delete your own account") : t("Delete {{username}}", { username: user.username }),
      icon: Trash2,
      onSelect: () => onDelete(user),
      disabled: isSelf,
      danger: true,
    },
  ];

  return (
    <tr
      className={cn(
        "transition-colors [@media(hover:hover)]:hover:bg-muted/40 has-[[aria-expanded=true]]:bg-muted/40",
        selected && "bg-muted/40",
      )}
    >
      <td className="w-px py-2 pl-3 pr-1 md:pl-4 xl:pl-5">
        {/* The label pads the 16 px box out to a thumb-sized target. */}
        <label className="-m-2 inline-flex cursor-pointer p-2 [@media(hover:none)]:-m-3 [@media(hover:none)]:p-3.5">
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
      <td className={cn(CELL, "w-full py-2.5 sm:w-[38%]")}>
        <div className="flex items-center gap-3">
          {/* 手机上让给名字：头像是随机的小图，认不出人。 */}
          <span className={cn("shrink-0 max-sm:hidden", user.disabled && "opacity-50")}>
            <UserAvatar username={user.username} userId={user.id} avatar={user.avatar} role={user.role} size={36} />
          </span>
          <div className="min-w-0">
            {/* 名字是分清两行的唯一依据，长了就换行，不截断。 */}
            <div
              className={cn(
                "font-medium [overflow-wrap:anywhere]",
                user.disabled ? "text-[var(--muted-foreground)]" : "text-[var(--foreground)]",
              )}
            >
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
            </div>
            <div
              className={cn(
                "mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--muted-foreground)]",
                NOT_WIDE,
              )}
            >
              {[user.preset && presetLabel(t, user.preset), !isStudent && summary].filter(Boolean).join(" · ")}
              {user.disabled && <span className={cn(chip, "-my-0.5")}>{t("Account disabled")}</span>}
            </div>
          </div>
        </div>
      </td>
      <td className={cn(CELL, WIDE_COLUMN, "whitespace-nowrap py-3 text-[13px] text-[var(--muted-foreground)]")}>
        {user.disabled ? <span className={cn(chip, "-ml-2.5")}>{t("Account disabled")}</span> : t("Active")}
      </td>
      <td className={cn(CELL, WIDE_COLUMN, "whitespace-nowrap py-3 text-[13px] text-[var(--muted-foreground)]")}>
        {summary}
        {user.preset && (
          <span className="mt-0.5 block text-xs">
            {t("Preset: {{preset}}", { preset: presetLabel(t, user.preset) })}
          </span>
        )}
      </td>
      <td className={cn(CELL, "py-2")}>
        {isStudent ? (
          <GradeSelect
            value={user.grade}
            onChange={(grade) => onSetGrade(user, grade)}
            aria-label={t("Grade of {{username}}", { username: user.username })}
            className={cn(QUIET_SELECT, (user.disabled || user.grade == null) && "text-[var(--muted-foreground)]")}
          />
        ) : (
          <span className="text-[var(--muted-foreground)]">—</span>
        )}
      </td>
      <td className={cn(CELL, JOINED_COLUMN, "whitespace-nowrap py-3 text-[var(--muted-foreground)]")}>{joined}</td>
      <td className="py-2 pl-1 pr-1.5 md:pr-3 xl:pr-4">
        <RowActions username={user.username} actions={actions} compact={compact} />
      </td>
    </tr>
  );
});
