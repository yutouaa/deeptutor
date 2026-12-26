"use client";

import type { MouseEvent, Ref } from "react";
import Image from "next/image";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { BookMarked, ChevronsRight, History, type LucideIcon } from "lucide-react";
import { UserAvatar } from "@/components/UserAvatar";
import type { AuthStatus } from "@/lib/auth";
import { cn } from "@/shared/ui/styles";
import Tooltip from "@/shared/ui/Tooltip";
import { QuotaMini } from "./QuotaCard";
import type { StudentMode } from "./modes";
import { isOpen, type PendingNavigation } from "./pending-navigation";
import { STUDENT_ACCOUNT_PATH, STUDENT_HOME, STUDENT_MISTAKES_PATH } from "./routes";

// 一格就是官方侧栏的一行竖过来：同一个圆角、同一个深浅、停上去和选中的底色也一样。
const ITEM =
  "flex w-[52px] shrink-0 flex-col items-center gap-1.5 rounded-[var(--dt-nav-radius)] py-2 text-[11px] leading-none transition-colors";
const REST =
  "text-[var(--dt-nav-ink)] hover:bg-[var(--accent)] hover:text-[var(--foreground)] active:bg-[var(--accent)]";

function Face({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <>
      <Icon size={16} strokeWidth={1.6} className="shrink-0" />
      <span className="max-w-full truncate">{label}</span>
    </>
  );
}

/**
 * 侧栏收起后的窄条：和官方收起后的侧栏一样 60px 宽、同样的先后次序。
 * 官方那条只有图标，名字靠鼠标停上去才看得见；平板没有鼠标，所以图标下面写上名字。
 * 放不下的两样（历史记录、额度）各留一个入口，点了把完整的侧栏打开。
 * 手机横过来也有 800 多宽，但只有 390 高：标志和额度让开，五个入口一屏放得下。
 */
export function StudentRail({
  modes,
  status,
  navigation,
  covered,
  onHome,
  onStartMode,
  onExpand,
  expandRef,
}: {
  modes: StudentMode[];
  status: AuthStatus | null;
  navigation: PendingNavigation;
  /** 完整的侧栏正盖在上面：这里的按钮看不见，键盘也不该走到。 */
  covered: boolean;
  onHome: () => void;
  onStartMode: (capability: string) => void;
  onExpand: (event: MouseEvent) => void;
  expandRef: Ref<HTMLButtonElement>;
}) {
  const { t } = useTranslation();
  const onMistakes = isOpen(navigation, STUDENT_MISTAKES_PATH);
  const onAccount = isOpen(navigation, STUDENT_ACCOUNT_PATH);
  return (
    <aside
      data-testid="student-rail"
      inert={covered ? true : undefined}
      className="dt-product-sidebar flex h-dvh w-[60px] shrink-0 flex-col items-center bg-[var(--secondary)] py-2"
    >
      <Link
        href={STUDENT_HOME}
        prefetch={false}
        onClick={onHome}
        aria-label={t("DeepTutor")}
        className="grid h-9 w-11 shrink-0 place-items-center [@media(max-height:500px)]:hidden"
      >
        <Image src="/brand/color-logo.png" alt="" width={22} height={22} className="h-[22px] w-[22px]" />
      </Link>
      <Tooltip label={t("Expand sidebar")} side="right">
        <button
          ref={expandRef}
          type="button"
          onClick={onExpand}
          aria-expanded={covered}
          aria-label={t("Expand sidebar")}
          className="dt-nav-icon min-h-9 min-w-11 [@media(hover:none)]:min-h-11"
        >
          <ChevronsRight size={17} strokeWidth={1.6} />
        </button>
      </Tooltip>
      <div aria-hidden className="dt-rail-divider shrink-0 [@media(max-height:500px)]:hidden" />

      <nav
        aria-label={t("Study modes")}
        className="hide-scrollbar flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto overscroll-contain"
      >
        {modes.map((mode) => (
          <button
            key={mode.capability || "chat"}
            type="button"
            onClick={() => onStartMode(mode.capability)}
            className={cn(ITEM, REST)}
          >
            <Face icon={mode.icon} label={mode.label} />
          </button>
        ))}
        <Link
          href={STUDENT_MISTAKES_PATH}
          prefetch={false}
          onClick={(event) => navigation.start(STUDENT_MISTAKES_PATH, event)}
          aria-current={onMistakes ? "page" : undefined}
          className={cn(ITEM, onMistakes ? "bg-[var(--accent)] font-medium text-[var(--foreground)]" : REST)}
        >
          <Face icon={BookMarked} label={t("Mistake book")} />
        </Link>
        <button type="button" onClick={onExpand} aria-expanded={covered} className={cn(ITEM, REST)}>
          <Face icon={History} label={t("History")} />
        </button>
      </nav>

      <div className="flex shrink-0 flex-col items-center gap-1 pt-1.5">
        <div className="[@media(max-height:500px)]:hidden">
          <QuotaMini onOpen={onExpand} />
        </div>
        <Tooltip label={status?.username ?? t("My account")} side="right">
          <Link
            href={STUDENT_ACCOUNT_PATH}
            prefetch={false}
            onClick={(event) => navigation.start(STUDENT_ACCOUNT_PATH, event)}
            aria-label={t("My account")}
            aria-current={onAccount ? "page" : undefined}
            className={cn(
              "grid h-11 w-11 place-items-center rounded-[var(--dt-nav-radius)] transition-colors",
              onAccount ? "bg-[var(--accent)]" : "hover:bg-[var(--accent)] active:bg-[var(--accent)]",
            )}
          >
            {/* 头像晚一点到，位置先留着。 */}
            <span className="h-6 w-6">
              {status?.username ? (
                <UserAvatar
                  username={status.username}
                  userId={status.user_id}
                  avatar={status.avatar}
                  role={status.role}
                  size={24}
                  suppressTitle
                />
              ) : null}
            </span>
          </Link>
        </Tooltip>
      </div>
    </aside>
  );
}
