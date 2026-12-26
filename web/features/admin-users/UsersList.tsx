"use client";

import { Fragment, useCallback, useMemo, useState } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ListGroup, ToolbarButton } from "@/components/admin/AdminList";
import { GrantEditor } from "@/features/multi-user/components/GrantEditor";
import { BookPermissionEditor } from "@/features/multi-user/components/BookPermissionEditor";
import { LearnerProfileEditor } from "@/features/multi-user/components/LearnerProfileEditor";
import { GuardianRelationshipsEditor } from "@/features/multi-user/components/GuardianRelationshipsEditor";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import type { UserRecord } from "@/lib/admin-api";
import { cn } from "@/shared/ui/styles";
import { arrangeStages, groupByStage, layoutShape, type StageGroup, type StageLayout } from "./stages";
import { useGlide } from "./use-glide";
import { UserCard, type UserCardProps } from "./UserCard";

const TRACKS: Record<number, string> = { 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3" };
const SPAN: Record<number, string> = { 1: "", 2: "col-span-2", 3: "col-span-3" };

/** 名单并排几栏：手机一栏，平板和小一点的电脑窗口两栏，再宽三栏（后台正文最宽就是三栏）。读取时的占位（`page.tsx`）用同样两个宽度。 */
function useListColumns(): 1 | 2 | 3 {
  const three = useMediaQuery("(min-width: 1240px)");
  const two = useMediaQuery("(min-width: 720px)");
  return three ? 3 : two ? 2 : 1;
}

/** 现在的摆法；只有值得换时才换（见 `arrangeStages`）。 */
function useStageLayout(groups: StageGroup[], room: number): StageLayout {
  const [shown, setShown] = useState<StageLayout>();
  const next = useMemo(() => arrangeStages(groups, room, shown), [groups, room, shown]);
  if (!shown || layoutShape(shown) !== layoutShape(next)) setShown(next);
  return next;
}

export interface UsersListProps extends Omit<UserCardProps, "user" | "isSelf" | "selected" | "enabling" | "expanded"> {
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

/** 名单按学段分成几片，一人一张卡片（见 `UserCard`）；不是学生的账号单独一片，排在最后。 */
export function UsersList({
  allUsers,
  rows,
  currentUser,
  selected,
  enabling,
  expandedUserId,
  editorRound,
  onSetGrade,
  ...cardProps
}: UsersListProps) {
  const { t } = useTranslation();
  const room = useListColumns();
  const stages = useMemo(() => groupByStage(rows.filter((user) => user.preset === "student")), [rows]);
  const { tracks, columns } = useStageLayout(stages, room);
  const others = useMemo(() => rows.filter((user) => user.preset !== "student"), [rows]);
  const { root, remember } = useGlide();
  const setGrade = useCallback(
    (user: UserRecord, grade: number | null) => {
      remember(user.username);
      onSetGrade(user, grade);
    },
    [onSetGrade, remember],
  );

  const isExpanded = (user: UserRecord) => Boolean(user.id) && user.preset !== "student" && expandedUserId === user.id;
  const card = (user: UserRecord) => (
    <UserCard
      key={user.username}
      user={user}
      isSelf={user.username === currentUser}
      selected={selected.has(user.username)}
      enabling={enabling.includes(user.username)}
      expanded={isExpanded(user)}
      onSetGrade={setGrade}
      {...cardProps}
    />
  );

  return (
    <div ref={root} className="space-y-4">
      {rows.length > others.length && (
        <div className={cn("grid items-start gap-4", TRACKS[tracks])}>
          {columns.map((column) => (
            <div key={column.groups[0].id} className={cn("min-w-0 space-y-4", SPAN[column.span])}>
              {column.groups.map((group) => (
                <ListGroup
                  key={group.id}
                  data-glide={`stage:${group.id}`}
                  title={group.title ?? t("No grade yet")}
                  count={group.users.length}
                  color={group.color}
                  className={TRACKS[column.span]}
                >
                  {group.users.map(card)}
                </ListGroup>
              ))}
            </div>
          ))}
        </div>
      )}
      {others.length > 0 && (
        // `grid-flow-dense`：设置在这个人下面占满一整行，后面的卡片往前补，不留洞。
        <ListGroup
          title={t("Other accounts")}
          count={others.length}
          className={cn("grid-flow-dense", TRACKS[room])}
        >
          {others.map((user) => (
            <Fragment key={user.username}>
              {card(user)}
              {isExpanded(user) && (
                // 里面有不换行的长书名、长提示：不用 grid 隔开的话会把整页撑宽。
                <li
                  key={editorRound}
                  aria-label={t("Manage assignments: {{username}}", { username: user.username })}
                  className="col-span-full grid grid-cols-1 overflow-hidden rounded-[14px] bg-[var(--card)]"
                >
                  {/* 这一块铺在整行下面，上面并排着好几个人：先写清楚是谁的。 */}
                  <div className="flex items-center justify-between gap-3 pb-1 pl-4 pr-2 pt-2">
                    <p className="min-w-0 text-[14px] font-medium [overflow-wrap:anywhere]">
                      {t("Manage assignments: {{username}}", { username: user.username })}
                    </p>
                    <ToolbarButton icon={X} onClick={() => cardProps.onToggleExpand(user.id)}>
                      {t("Close")}
                    </ToolbarButton>
                  </div>
                  <GrantEditor key={user.id} userId={user.id} lockLearningPolicy={user.preset === "learner"} />
                  <BookPermissionEditor userId={user.id} />
                  {user.preset === "learner" && (
                    <>
                      <GuardianRelationshipsEditor learnerId={user.id} learnerUsername={user.username} users={allUsers} />
                      <LearnerProfileEditor username={user.username} />
                    </>
                  )}
                </li>
              )}
            </Fragment>
          ))}
        </ListGroup>
      )}
    </div>
  );
}
