"use client";

import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { GrantEditor } from "@/features/multi-user/components/GrantEditor";
import { BookPermissionEditor } from "@/features/multi-user/components/BookPermissionEditor";
import { LearnerProfileEditor } from "@/features/multi-user/components/LearnerProfileEditor";
import { GuardianRelationshipsEditor } from "@/features/multi-user/components/GuardianRelationshipsEditor";
import type { UserRecord } from "@/lib/admin-api";
import type { Language } from "@/lib/datetime";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/shared/ui";
import { COMPACT_ACTIONS } from "./RowActions";
import { CELL, JOINED_COLUMN, UserRow, WIDE_COLUMN, type UserRowProps } from "./UserRow";

type RowHandlers = Pick<
  UserRowProps,
  "lang" | "onToggleSelect" | "onToggleExpand" | "onSetGrade" | "onResetPassword" | "onParentLink" | "onEnable" | "onDisable" | "onDelete"
>;

export interface UsersTableProps extends RowHandlers {
  /** Every account, for the guardian editor's picker. */
  allUsers: UserRecord[];
  /** The accounts to show (already filtered). */
  rows: UserRecord[];
  currentUser: string | null;
  selected: ReadonlySet<string>;
  /** Accounts being switched back on right now. */
  enabling: readonly string[];
  expandedUserId: string | null;
  /** Goes up when the open editors have to read their data again. */
  editorRound: number;
  allSelected: boolean;
  /** Nothing in the list can be selected (only the signed-in account is left). */
  selectionDisabled: boolean;
  onToggleAll: () => void;
}

/**
 * 同一张表，手机、平板、电脑都是一人一行，只是放得下几列不一样（见 `UserRow` 里的几个列名）。
 */
export function UsersTable({
  allUsers,
  rows,
  currentUser,
  selected,
  enabling,
  expandedUserId,
  editorRound,
  allSelected,
  selectionDisabled,
  onToggleAll,
  ...handlers
}: UsersTableProps) {
  const { t } = useTranslation();
  const compact = useMediaQuery(COMPACT_ACTIONS);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wider text-[var(--muted-foreground)] [&>th]:whitespace-nowrap [&>th]:py-3 [&>th]:font-medium">
            <th className="w-px pl-3 pr-1 md:pl-4 xl:pl-5">
              <label className="-m-2 inline-flex cursor-pointer p-2 [@media(hover:none)]:-m-3 [@media(hover:none)]:p-3.5">
                <input
                  type="checkbox"
                  checked={allSelected}
                  disabled={selectionDisabled}
                  onChange={onToggleAll}
                  aria-label={t("Select displayed users")}
                  className="h-4 w-4 rounded border-[var(--border)] accent-[var(--foreground)]"
                />
              </label>
            </th>
            <th className={CELL}>{t("Username")}</th>
            <th className={cn(CELL, WIDE_COLUMN)}>{t("Status")}</th>
            <th className={cn(CELL, WIDE_COLUMN)}>{t("Authorization summary")}</th>
            <th className={CELL}>{t("Grade")}</th>
            <th className={cn(CELL, JOINED_COLUMN)}>{t("Joined")}</th>
            <th className="pl-1 pr-1.5 text-right md:pr-3 xl:pr-4">
              <span className={compact ? "sr-only" : undefined}>{t("Actions")}</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {rows.map((user) => (
            <Fragment key={user.username}>
              <UserRow
                user={user}
                isSelf={user.username === currentUser}
                selected={selected.has(user.username)}
                enabling={enabling.includes(user.username)}
                compact={compact}
                {...handlers}
              />
              {Boolean(user.id) && user.preset !== "student" && expandedUserId === user.id && (
                <tr key={editorRound}>
                  <td colSpan={7} className="p-0">
                    {/* 里面有不换行的长书名、长提示：不隔开的话会把整张表撑宽，「⋯」就跑出屏幕了。 */}
                    <div className="grid grid-cols-1">
                      <GrantEditor key={user.id} userId={user.id} lockLearningPolicy={user.preset === "learner"} />
                      <BookPermissionEditor userId={user.id} />
                      {user.preset === "learner" && (
                        <>
                          <GuardianRelationshipsEditor
                            learnerId={user.id}
                            learnerUsername={user.username}
                            users={allUsers}
                          />
                          <LearnerProfileEditor username={user.username} />
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
