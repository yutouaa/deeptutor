"use client";

import Link from "next/link";
import { memo } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AvatarTile } from "@/components/admin/AvatarTile";
import { studentDataPath } from "@/features/admin-data/model";
import { GradeSelect } from "@/features/student-shell/GradeSelect";
import { gradeLabel } from "@/features/student-shell/grades";
import type { UserRecord } from "@/lib/admin-api";
import type { Language } from "@/lib/datetime";
import { cn } from "@/shared/ui/styles";
import { formatJoinedDate, formatJoinedDay } from "./format-date";
import { presetLabel } from "./preset-label";
import { RowActions, type RowActionSpec } from "./RowActions";
import { useUserActions, type UserActionHandlers } from "./use-user-actions";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]";

export interface UserRowProps extends UserActionHandlers {
  user: UserRecord;
  isSelf: boolean;
  /** 点了「选择」：整行变成一个勾选框，操作先收起来。 */
  selecting: boolean;
  selected: boolean;
  /** 恢复这个账号的请求还没回来。 */
  enabling: boolean;
  lang: Language;
  onToggleSelect: (username: string) => void;
  onSetGrade: (user: UserRecord, grade: number | null) => void;
}

/**
 * 一个账号，一行：头像、名字、下面一行小字是年级，右边是注册的日子和「⋯」。没有横线和表头，
 * 指到哪一行，哪一行就从淡底上浮起来。各种宽度都是这一行，手机上日期挪到名字下面。
 */
export const UserRow = memo(function UserRow({
  user,
  isSelf,
  selecting,
  selected,
  enabling,
  lang,
  onToggleSelect,
  onSetGrade,
  ...handlers
}: UserRowProps) {
  const { t } = useTranslation();
  const actions = useUserActions(user, { isSelf, enabling, ...handlers });
  const joined = t("Joined {{date}}", { date: formatJoinedDay(user.created_at, lang) });
  const joinedInFull = t("Joined {{date}}", { date: formatJoinedDate(user.created_at, lang) });

  return (
    <div
      className={cn(
        "group/row relative grid min-h-16 [@media(hover:none)]:min-h-20 grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-3.5 rounded-xl px-3 py-2 transition-[background-color,box-shadow]",
        selecting && selected
          ? "bg-[color-mix(in_srgb,var(--primary)_6%,transparent)] dark:bg-[color-mix(in_srgb,var(--primary)_9%,transparent)]"
          : // 深色里没有更亮的白纸，就轻轻提亮一点。
            "[--lift:0_1px_3px_rgb(15_15_15/0.07)] dark:[--lift:none] has-[[aria-expanded=true]]:bg-[var(--card)] has-[[aria-expanded=true]]:[box-shadow:var(--lift)] dark:has-[[aria-expanded=true]]:bg-[rgb(var(--dt-ink,255_255_255)/0.05)] [@media(hover:hover)]:hover:bg-[var(--card)] [@media(hover:hover)]:hover:[box-shadow:var(--lift)] dark:[@media(hover:hover)]:hover:bg-[rgb(var(--dt-ink,255_255_255)/0.05)]",
      )}
    >
      {selecting && (
        // 勾选框就是整行：透明地铺满，点哪儿都算；看得见的勾画在「⋯」让出来的那一格。
        <input
          type="checkbox"
          checked={selected}
          disabled={isSelf}
          onChange={() => onToggleSelect(user.username)}
          aria-label={t("Select {{username}}", { username: user.username })}
          className="absolute inset-0 z-10 cursor-pointer appearance-none rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed"
        />
      )}
      <AvatarTile user={user} />

      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[14px] leading-[22px]">
          {/* 名字是分清两行的唯一依据，长了就换行，不截断。 */}
          <span
            className={cn(
              "min-w-0 font-medium [overflow-wrap:anywhere]",
              user.disabled ? "text-[var(--muted-foreground)]" : "text-[var(--foreground)]",
            )}
          >
            {/* 选人时整行就是一个勾选框，名字不再是链接：按 Tab 不会停在它上面，也不会一回车就离开这一页。 */}
            {user.id && user.role !== "admin" && !selecting ? (
              <Link
                href={studentDataPath(user.id)}
                // 手指点的设备上这一行有 80 高：上半截归名字，下半截归年级，互相不压着。
                className={cn(
                  FOCUS,
                  "rounded [@media(hover:hover)]:hover:underline [@media(hover:none)]:-mt-5 [@media(hover:none)]:inline-block [@media(hover:none)]:pt-5",
                )}
              >
                {user.username}
              </Link>
            ) : (
              user.username
            )}
          </span>
          {isSelf && <span className="text-xs text-[var(--muted-foreground)]">{t("(you)")}</span>}
          {/* 平常的不写，只标出不一样的。 */}
          {user.disabled && (
            <span className="rounded-full bg-[rgb(var(--dt-ink,55_53_47)/0.07)] px-2 text-xs leading-5 text-[var(--muted-foreground)]">
              {t("Account disabled")}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 text-[13px] leading-5 text-[var(--muted-foreground)]">
          {user.preset === "student" ? (
            <GradeField user={user} readOnly={selecting} onSetGrade={onSetGrade} />
          ) : (
            <span>
              {[user.preset && presetLabel(t, user.preset), user.book_permission ? t("Configured") : t("Not configured")]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
          <span className="sm:hidden">{joined}</span>
        </div>
      </div>

      <div className="flex items-center gap-1">
        {/* 平时是注册的日子；鼠标指过来，同一个地方换成最常用的两件事，不用先点「⋯」。 */}
        <div className="grid items-center justify-items-end max-sm:hidden [&>*]:col-start-1 [&>*]:row-start-1">
          <span
            title={joinedInFull}
            className={cn(
              "whitespace-nowrap pr-1.5 text-[13px] text-[var(--muted-foreground)]",
              !selecting &&
                "transition-opacity lg:[@media(hover:hover)_and_(not_(any-pointer:coarse))]:group-hover/row:opacity-0 lg:[@media(hover:hover)_and_(not_(any-pointer:coarse))]:group-has-[:focus-visible]/row:opacity-0 lg:[@media(hover:hover)_and_(not_(any-pointer:coarse))]:group-has-[[aria-expanded=true]]/row:!opacity-100",
            )}
          >
            {joined}
          </span>
          {!selecting && <Shortcuts actions={actions} />}
        </div>
        {selecting ? (
          <CheckMark checked={selected} disabled={isSelf} />
        ) : (
          <RowActions username={user.username} actions={actions} />
        )}
      </div>
    </div>
  );
});

/**
 * 最常用的两件事直接写在行里，只给用鼠标的电脑；别的设备都在「⋯」里。看不见的时候也点不到，免得
 * 点日期点出别的事；带触摸屏的笔记本也不写，手指一碰就算「指过去」，同样会点错。
 */
function Shortcuts({ actions }: { actions: readonly RowActionSpec[] }) {
  const className = cn(
    FOCUS,
    "inline-flex h-8 items-center whitespace-nowrap rounded-[9px] px-2.5 text-[13px] text-[var(--muted-foreground)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--foreground)]",
  );
  return (
    <div
      data-testid="row-shortcuts"
      className="pointer-events-none hidden items-center opacity-0 transition-opacity lg:[@media(hover:hover)_and_(not_(any-pointer:coarse))]:flex group-hover/row:pointer-events-auto group-hover/row:opacity-100 group-has-[:focus-visible]/row:pointer-events-auto group-has-[:focus-visible]/row:opacity-100 group-has-[[aria-expanded=true]]/row:!pointer-events-none group-has-[[aria-expanded=true]]/row:!opacity-0"
    >
      {actions
        .filter((action) => !action.danger)
        .slice(0, 2)
        .map(({ text, label, href, onSelect }) =>
          href ? (
            <Link key={text} href={href} aria-label={label} className={className}>
              {text}
            </Link>
          ) : (
            <button key={text} type="button" onClick={onSelect} aria-label={label} className={className}>
              {text}
            </button>
          ),
        )}
    </div>
  );
}

/** 看得见的勾；真正的勾选框铺满整行。 */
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
            ? "bg-[var(--primary)] text-[var(--primary-foreground)] forced-colors:bg-[Highlight]"
            : "border-[1.5px] border-[color-mix(in_srgb,var(--muted-foreground)_80%,transparent)]",
        )}
      >
        {checked && <Check size={13} strokeWidth={3} />}
      </span>
    </span>
  );
}

/** 年级写在名字下面那行小字里，指上去才有一层淡底；真正的下拉框透明地盖在上面，手指点时比看到的大一圈。 */
function GradeField({
  user,
  readOnly,
  onSetGrade,
}: {
  user: UserRecord;
  readOnly: boolean;
  onSetGrade: (user: UserRecord, grade: number | null) => void;
}) {
  const { t } = useTranslation();
  return (
    <span
      className={cn(
        "relative -mx-1.5 inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--ring)]",
        !readOnly &&
          "[@media(hover:hover)]:hover:bg-[var(--accent)] [@media(hover:hover)]:hover:text-[var(--foreground)]",
      )}
    >
      <span aria-hidden={!readOnly || undefined}>{gradeLabel(user.grade) || t("No grade yet")}</span>
      {/* 选人时箭头只是看不见，位置还在，后面的字不会跳。 */}
      <ChevronDown aria-hidden size={12} strokeWidth={1.8} className={cn("opacity-60", readOnly && "invisible")} />
      {!readOnly && (
        <GradeSelect
          value={user.grade}
          onChange={(grade) => onSetGrade(user, grade)}
          aria-label={t("Grade of {{username}}", { username: user.username })}
          className="absolute inset-0 w-full cursor-pointer appearance-none bg-[var(--background)] text-[13px] opacity-0 [@media(hover:none)]:-inset-x-2 [@media(hover:none)]:bottom-auto [@media(hover:none)]:-top-[3px] [@media(hover:none)]:h-11 [@media(hover:none)]:w-[calc(100%+1rem)] [@media(hover:none)]:text-base"
        />
      )}
    </span>
  );
}
