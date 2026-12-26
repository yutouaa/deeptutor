"use client";

import Link from "next/link";
import { Fragment, memo } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { listCardClass } from "@/components/admin/AdminList";
import { AvatarTile } from "@/components/admin/AvatarTile";
import { studentDataPath } from "@/features/admin-data/model";
import { GradeSelect } from "@/features/student-shell/GradeSelect";
import { gradeLabel } from "@/features/student-shell/grades";
import type { UserRecord } from "@/lib/admin-api";
import type { Language } from "@/lib/datetime";
import { cn } from "@/shared/ui/styles";
import { formatJoinedDate, formatJoinedDay } from "./format-date";
import { presetLabel } from "./preset-label";
import { RowActions } from "./RowActions";
import { useUserActions, type UserActionHandlers } from "./use-user-actions";

export interface UserCardProps extends UserActionHandlers {
  user: UserRecord;
  isSelf: boolean;
  /** 点了「选择」：整张卡片变成一个勾选框，操作先收起来。 */
  selecting: boolean;
  selected: boolean;
  /** 这个人的设置正开着（见 `UsersList`）：卡片换成浅底，看得出下面那块是谁的。 */
  expanded: boolean;
  /** 恢复这个账号的请求还没回来。 */
  enabling: boolean;
  lang: Language;
  onToggleSelect: (username: string) => void;
  onSetGrade: (user: UserRecord, grade: number | null) => void;
}

/** 一个账号，一张没有边框的白卡片：头像、名字、下面一行小字是年级，右边是「⋯」。 */
export const UserCard = memo(function UserCard({
  user,
  isSelf,
  selecting,
  selected,
  expanded,
  enabling,
  lang,
  onToggleSelect,
  onSetGrade,
  ...handlers
}: UserCardProps) {
  const { t } = useTranslation();
  const actions = useUserActions(user, { isSelf, enabling, ...handlers });

  return (
    <li
      data-glide={user.username}
      className={cn(
        listCardClass(selecting ? selected : expanded),
        "group/card relative grid min-h-16 grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-3 py-2 pl-3 pr-2 [@media(hover:none)]:min-h-20 [@media(hover:none)]:py-4 [@media(hover:none)]:pr-1",
      )}
    >
      {selecting && (
        // 勾选框就是整张卡片：透明地铺满，点哪儿都算；看得见的勾画在「⋯」让出来的那一格。
        <input
          type="checkbox"
          checked={selected}
          disabled={isSelf}
          onChange={() => onToggleSelect(user.username)}
          aria-label={t("Select {{username}}", { username: user.username })}
          className="absolute inset-0 z-10 cursor-pointer appearance-none rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed"
        />
      )}
      <AvatarTile user={user} />

      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[14px] leading-[22px]">
          {/* 名字是分清两个人的唯一依据，长了就换行，不截断。 */}
          <span
            className={cn(
              "min-w-0 font-medium [overflow-wrap:anywhere]",
              user.disabled ? "text-[var(--muted-foreground)]" : "text-[var(--foreground)]",
            )}
          >
            {/* 选人时整张卡片就是一个勾选框，名字不再是链接：按 Tab 不会停在它上面，也不会一回车就离开这一页。 */}
            {user.id && user.role !== "admin" && !selecting ? (
              <Link
                href={studentDataPath(user.id)}
                // 手指点的设备上卡片至少 80 高：上半截归名字，下半截归年级，互相不压着，也不伸到别的卡片上。
                className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] [@media(hover:hover)]:hover:underline [@media(hover:none)]:-mt-[22px] [@media(hover:none)]:inline-block [@media(hover:none)]:pt-[22px]"
              >
                <BreakableName name={user.username} />
              </Link>
            ) : (
              <BreakableName name={user.username} />
            )}
          </span>
          {isSelf && <span className="text-xs text-[var(--muted-foreground)]">{t("(you)")}</span>}
          {/* 平常的不写，只标出不一样的。 */}
          {user.disabled && (
            <span className="rounded-full bg-[color-mix(in_srgb,var(--foreground)_7%,transparent)] px-2 text-xs leading-5 text-[var(--muted-foreground)]">
              {t("Account disabled")}
            </span>
          )}
        </div>
        <div className={cn("flex items-center gap-x-2.5 text-[13px] leading-5 text-[var(--muted-foreground)] [@media(hover:none)]:flex-wrap", selecting && "flex-wrap")}>
          {user.preset !== "student" ? (
            <span>
              {[user.preset && presetLabel(t, user.preset), user.book_permission ? t("Configured") : t("Not configured")]
                .filter(Boolean)
                .join(" · ")}
            </span>
          ) : selecting ? (
            user.grade != null && <span>{gradeLabel(user.grade)}</span>
          ) : (
            <GradeField user={user} onSetGrade={onSetGrade} />
          )}
          {/* 平时不占眼睛：鼠标指到这个人，或者正在挑人的时候才写；手指没有「指到」，就一直写着。 */}
          <span
            title={t("Joined {{date}}", { date: formatJoinedDate(user.created_at, lang) })}
            className={cn(
              "min-w-0 text-xs leading-5",
              !selecting &&
                "transition-opacity [@media(hover:hover)]:truncate [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/card:opacity-100 [@media(hover:hover)]:group-has-[:focus-visible]/card:opacity-100",
            )}
          >
            {t("Joined {{date}}", { date: formatJoinedDay(user.created_at, lang) })}
          </span>
        </div>
      </div>

      {selecting ? (
        <CheckMark checked={selected} disabled={isSelf} />
      ) : (
        <RowActions username={user.username} actions={actions} />
      )}
    </li>
  );
});

/** 长名字优先在点、下划线、短横后面换行，不从单词中间断开。 */
function BreakableName({ name }: { name: string }) {
  return (name.match(/[^._@-]*[._@-]+|[^._@-]+/g) ?? []).map((part, index) => (
    <Fragment key={index}>
      {index > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}

/** 看得见的勾；真正的勾选框铺满整张卡片。 */
function CheckMark({ checked, disabled }: { checked: boolean; disabled: boolean }) {
  return (
    <span
      aria-hidden
      className={cn("grid h-9 w-9 shrink-0 place-items-center [@media(hover:none)]:h-11 [@media(hover:none)]:w-11", disabled && "opacity-30")}
    >
      <span
        className={cn(
          "grid h-[22px] w-[22px] place-items-center rounded-full transition-colors",
          checked
            ? "bg-[var(--primary)] text-[var(--primary-foreground)] forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]"
            : "border-[1.5px] border-[color-mix(in_srgb,var(--muted-foreground)_80%,transparent)]",
        )}
      >
        {checked && <Check size={13} strokeWidth={3} />}
      </span>
    </span>
  );
}

/**
 * 年级写在名字下面那行小字里，箭头在指到这张卡片时才出来；还没选的做成一小块，在等人来填。真正的
 * 下拉框透明地盖在上面，手指点时比看到的大一圈。
 */
function GradeField({
  user,
  onSetGrade,
}: {
  user: UserRecord;
  onSetGrade: (user: UserRecord, grade: number | null) => void;
}) {
  const { t } = useTranslation();
  const label = gradeLabel(user.grade);
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center gap-1 whitespace-nowrap transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--ring)] forced-colors:has-[:focus-visible]:outline forced-colors:has-[:focus-visible]:outline-2",
        label
          ? "-mx-1.5 rounded-md px-1.5 [@media(hover:hover)]:hover:bg-[var(--accent)] [@media(hover:hover)]:hover:text-[var(--foreground)]"
          : "rounded-full bg-[color-mix(in_srgb,var(--foreground)_6%,transparent)] px-2.5 text-[12.5px] text-[var(--foreground)] [@media(hover:hover)]:hover:bg-[color-mix(in_srgb,var(--foreground)_10%,transparent)]",
      )}
    >
      <span aria-hidden>{label || t("Choose a grade")}</span>
      <ChevronDown
        aria-hidden
        size={12}
        strokeWidth={1.8}
        className={cn(
          "opacity-60",
          label &&
            "transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/card:opacity-60 [@media(hover:hover)]:group-has-[:focus-visible]/card:opacity-60",
        )}
      />
      <GradeSelect
        value={user.grade}
        onChange={(grade) => onSetGrade(user, grade)}
        aria-label={t("Grade of {{username}}", { username: user.username })}
        className="absolute inset-0 w-full cursor-pointer appearance-none bg-[var(--background)] text-[13px] opacity-0 [@media(hover:none)]:-inset-x-2 [@media(hover:none)]:-top-[3px] [@media(hover:none)]:bottom-auto [@media(hover:none)]:h-11 [@media(hover:none)]:w-[calc(100%+1rem)] [@media(hover:none)]:text-base"
      />
    </span>
  );
}
