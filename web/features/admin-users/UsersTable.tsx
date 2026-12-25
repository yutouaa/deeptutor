"use client";

import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { GrantEditor } from "@/features/multi-user/components/GrantEditor";
import { BookPermissionEditor } from "@/features/multi-user/components/BookPermissionEditor";
import { LearnerProfileEditor } from "@/features/multi-user/components/LearnerProfileEditor";
import { GuardianRelationshipsEditor } from "@/features/multi-user/components/GuardianRelationshipsEditor";
import type { UserRecord } from "@/lib/admin-api";
import type { Language } from "@/lib/datetime";
import { UserRow, type UserRowProps } from "./UserRow";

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

/** Table on desktop, stacked cards on a phone (the same DOM, laid out by the row classes). */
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
      <table className="w-full text-sm max-md:block md:min-w-[760px]">
        <thead className="max-md:hidden">
          <tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wider text-[var(--muted-foreground)]">
            <th className="w-12 px-5 py-3">
              <input
                type="checkbox"
                checked={allSelected}
                disabled={selectionDisabled}
                onChange={onToggleAll}
                aria-label={t("Select displayed users")}
                className="h-4 w-4 rounded border-[var(--border)] accent-[var(--foreground)]"
              />
            </th>
            <th className="px-5 py-3 font-medium">{t("Username")}</th>
            <th className="px-5 py-3 font-medium">{t("Status")}</th>
            <th className="px-5 py-3 font-medium">{t("Authorization summary")}</th>
            <th className="px-5 py-3 font-medium">{t("Grade")}</th>
            <th className="px-5 py-3 font-medium">{t("Joined")}</th>
            <th className="px-5 py-3 text-right font-medium">{t("Actions")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)] max-md:block">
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
                <tr key={editorRound} className="max-md:block">
                  <td colSpan={7} className="p-0 max-md:block">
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
