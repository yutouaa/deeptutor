"use client";

import Image from "next/image";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { BookMarked, ChevronsRight, History, type LucideIcon } from "lucide-react";
import { UserAvatar } from "@/components/UserAvatar";
import type { usePlanAdmission } from "@/features/plans/MyPlanSection";
import type { AuthStatus } from "@/lib/auth";
import { cn } from "@/shared/ui";
import Tooltip from "@/shared/ui/Tooltip";
import { QuotaMini } from "./QuotaCard";
import type { StudentMode } from "./modes";
import { isOpen, type PendingNavigation } from "./pending-navigation";
import { STUDENT_ACCOUNT_PATH, STUDENT_HOME, STUDENT_MISTAKES_PATH } from "./routes";

const ITEM =
  "flex w-[52px] shrink-0 flex-col items-center gap-1.5 rounded-lg py-2 text-[11px] leading-none transition-colors";
const REST = "text-[var(--foreground)] hover:bg-background/60 active:bg-background/60";

function Face({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <>
      <Icon size={17} strokeWidth={1.7} className="shrink-0" />
      <span className="max-w-full truncate">{label}</span>
    </>
  );
}

/**
 * 侧栏收起后的窄条：和官方收起后的侧栏一样 60px 宽、同样的先后次序。
 * 官方那条只有图标，名字靠鼠标停上去才看得见；平板没有鼠标，所以图标下面写上名字。
 * 放不下的两样（历史记录、额度）各留一个入口，点了把完整的侧栏打开。
 */
export function StudentRail({
  modes,
  status,
  plan,
  navigation,
  covered,
  onHome,
  onStartMode,
  onExpand,
}: {
  modes: StudentMode[];
  status: AuthStatus | null;
  plan: ReturnType<typeof usePlanAdmission>;
  navigation: PendingNavigation;
  /** 完整的侧栏正盖在上面：这里的按钮看不见，键盘也不该走到。 */
  covered: boolean;
  onHome: () => void;
  onStartMode: (capability: string) => void;
  onExpand: () => void;
}) {
  const { t } = useTranslation();
  const onMistakes = isOpen(navigation, STUDENT_MISTAKES_PATH);
  const onAccount = isOpen(navigation, STUDENT_ACCOUNT_PATH);
  return (
    <aside
      data-testid="student-rail"
      inert={covered ? true : undefined}
      className="flex h-dvh w-[60px] shrink-0 flex-col items-center bg-[var(--secondary)] py-2"
    >
      <Link
        href={STUDENT_HOME}
        prefetch={false}
        onClick={onHome}
        aria-label={t("DeepTutor")}
        className="grid h-9 w-11 shrink-0 place-items-center"
      >
        <Image src="/brand/color-logo.png" alt="" width={22} height={22} className="h-[22px] w-[22px]" />
      </Link>
      <Tooltip label={t("Expand sidebar")} side="right">
        <button
          type="button"
          onClick={onExpand}
          aria-label={t("Expand sidebar")}
          className="inline-flex h-9 w-11 shrink-0 items-center justify-center rounded-lg text-[var(--muted-foreground)] transition-colors hover:bg-background/60 hover:text-[var(--foreground)] active:bg-background/60 [@media(hover:none)]:h-11"
        >
          <ChevronsRight size={17} strokeWidth={1.6} />
        </button>
      </Tooltip>
      <div aria-hidden className="my-1 h-px w-[18px] shrink-0 bg-border/80" />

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
        <button type="button" onClick={onExpand} className={cn(ITEM, REST)}>
          <Face icon={History} label={t("History")} />
        </button>
      </nav>

      <div className="flex shrink-0 flex-col items-center gap-1 pt-1.5">
        <QuotaMini plan={plan} onOpen={onExpand} />
        <Tooltip label={status?.username ?? t("My account")} side="right">
          <Link
            href={STUDENT_ACCOUNT_PATH}
            prefetch={false}
            onClick={(event) => navigation.start(STUDENT_ACCOUNT_PATH, event)}
            aria-label={t("My account")}
            aria-current={onAccount ? "page" : undefined}
            className={cn(
              "grid h-11 w-11 place-items-center rounded-lg transition-colors",
              onAccount ? "bg-[var(--accent)]" : "hover:bg-background/60 active:bg-background/60",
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
