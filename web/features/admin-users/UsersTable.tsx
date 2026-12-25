"use client";

import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { GrantEditor } from "@/features/multi-user/components/GrantEditor";
import { BookPermissionEditor } from "@/features/multi-user/components/BookPermissionEditor";
import { LearnerProfileEditor } from "@/features/multi-user/components/LearnerProfileEditor";
import { GuardianRelationshipsEditor } from "@/features/multi-user/components/GuardianRelationshipsEditor";
import type { UserRecord } from "@/lib/admin-api";
import type { Language } from "@/lib/datetime";
import { UserRow, WIDE_COLUMN, type UserRowProps } from "./UserRow";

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
 * Table from 1024 px, cards below: stacked on a phone, two lines each on an upright tablet
 * (the same DOM, laid out by the row classes). Between 1024 and 1280, and on any tablet on its
 * side, summary and date move under the name so nothing is cut off next to the admin sidebar.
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
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm max-lg:block">
        {/* 卡片排版时表头只剩「全选」这一格。 */}
        <thead className="max-lg:block">
          <tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wider text-[var(--muted-foreground)] max-lg:block">
            <th className="w-12 px-5 py-3 max-lg:block max-lg:w-auto max-lg:p-0 lg:max-xl:pr-3">
              <label className="max-lg:flex max-lg:min-h-11 max-lg:items-center max-lg:gap-3 max-lg:px-4 lg:-m-3 lg:inline-flex lg:cursor-pointer lg:p-3">
                <input
                  type="checkbox"
                  checked={allSelected}
                  disabled={selectionDisabled}
                  onChange={onToggleAll}
                  aria-label={t("Select displayed users")}
                  className="h-4 w-4 rounded border-[var(--border)] accent-[var(--foreground)]"
                />
                <span aria-hidden className="font-normal normal-case tracking-normal lg:hidden">
                  {t("Select displayed users")}
                </span>
              </label>
            </th>
            <th className="whitespace-nowrap px-5 py-3 font-medium max-lg:hidden lg:max-xl:px-3">{t("Username")}</th>
            <th className="whitespace-nowrap px-5 py-3 font-medium max-lg:hidden lg:max-xl:px-3">{t("Status")}</th>
            <th className={`px-5 py-3 font-medium max-lg:hidden ${WIDE_COLUMN}`}>{t("Authorization summary")}</th>
            <th className="whitespace-nowrap px-5 py-3 font-medium max-lg:hidden lg:max-xl:px-3">{t("Grade")}</th>
            <th className={`px-5 py-3 font-medium max-lg:hidden ${WIDE_COLUMN}`}>{t("Joined")}</th>
            <th className="whitespace-nowrap px-5 py-3 text-right font-medium max-lg:hidden lg:max-xl:px-3">{t("Actions")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)] max-lg:block">
          {rows.map((user) => (
            <Fragment key={user.username}>
              <UserRow
                user={user}
                isSelf={user.username === currentUser}
                selected={selected.has(user.username)}
                enabling={enabling.includes(user.username)}
                {...handlers}
              />
              {Boolean(user.id) && user.preset !== "student" && expandedUserId === user.id && (
                <tr key={editorRound} className="max-lg:block">
                  <td colSpan={7} className="p-0 max-lg:block">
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
