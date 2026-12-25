"use client";

import { GrantEditor } from "@/features/multi-user/components/GrantEditor";
import { BookPermissionEditor } from "@/features/multi-user/components/BookPermissionEditor";
import { LearnerProfileEditor } from "@/features/multi-user/components/LearnerProfileEditor";
import { GuardianRelationshipsEditor } from "@/features/multi-user/components/GuardianRelationshipsEditor";
import type { UserRecord } from "@/lib/admin-api";
import { UserRow, type UserRowProps } from "./UserRow";

export interface UsersListProps extends Omit<UserRowProps, "user" | "isSelf" | "selected" | "enabling"> {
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
}

/** 名单：手机、平板、电脑都是一人一行（见 `UserRow`），行和行之间只靠空隙分开。 */
export function UsersList({
  allUsers,
  rows,
  currentUser,
  selected,
  enabling,
  expandedUserId,
  editorRound,
  ...rowProps
}: UsersListProps) {
  return (
    <ul className="space-y-0.5">
      {rows.map((user) => (
        <li key={user.username}>
          <UserRow
            user={user}
            isSelf={user.username === currentUser}
            selected={selected.has(user.username)}
            enabling={enabling.includes(user.username)}
            {...rowProps}
          />
          {Boolean(user.id) && user.preset !== "student" && expandedUserId === user.id && (
            // 里面有不换行的长书名、长提示：不用 grid 隔开的话会把整页撑宽。
            <div key={editorRound} className="my-1 grid grid-cols-1 overflow-hidden rounded-xl bg-[var(--card)]">
              <GrantEditor key={user.id} userId={user.id} lockLearningPolicy={user.preset === "learner"} />
              <BookPermissionEditor userId={user.id} />
              {user.preset === "learner" && (
                <>
                  <GuardianRelationshipsEditor learnerId={user.id} learnerUsername={user.username} users={allUsers} />
                  <LearnerProfileEditor username={user.username} />
                </>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
