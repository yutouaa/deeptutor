"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { BookMarked } from "lucide-react";
import { usePathname } from "next/navigation";
import { useTranslation } from "react-i18next";
import SessionList from "@/components/SessionList";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { useSidebarDrawer } from "@/components/layout/AppShell";
import { UserAvatar } from "@/components/UserAvatar";
import type { SidebarShellProps } from "@/features/ui-layout/types";
import { fetchAuthStatus, type AuthStatus } from "@/lib/auth";
import { QuotaCard } from "./QuotaCard";
import { studentModes } from "./modes";
import { STUDENT_ACCOUNT_PATH, STUDENT_HOME, STUDENT_MISTAKES_PATH } from "./routes";

/**
 * 点了侧栏里的一项，到新页面出来之前：那一项先亮起来，抽屉等换了页再收
 * （AppShell 一见地址变了就收）。以前是先收抽屉，网慢时露出来的还是原来那页，
 * 学生会以为没点上。点的就是当前页时没有换页可等，当场收。
 */
function usePendingNavigation() {
  const pathname = usePathname();
  const drawer = useSidebarDrawer();
  const [pending, setPending] = useState<string | null>(null);
  const [seenPathname, setSeenPathname] = useState(pathname);
  if (seenPathname !== pathname) {
    setSeenPathname(pathname);
    setPending(null);
  }
  const start = useCallback(
    (target: string, event?: MouseEvent) => {
      // 在新标签页打开，这一页不会动。
      if (event && (event.metaKey || event.ctrlKey || event.shiftKey)) return;
      if (target === pathname) {
        // 改主意点回当前页：前一次没换成的页也不再等了。
        setPending(null);
        drawer?.close();
      } else setPending(target);
    },
    [drawer, pathname],
  );
  /** 去了别处（新对话、首页）：等着的那一项不再亮着。 */
  const cancel = useCallback(() => setPending(null), []);
  return { pathname, pending, start, cancel };
}

type PendingNavigation = ReturnType<typeof usePendingNavigation>;

function isOpen({ pathname, pending }: PendingNavigation, path: string): boolean {
  return (pending ?? pathname).startsWith(path);
}

function AccountLink({ navigation }: { navigation: PendingNavigation }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<AuthStatus | null>(null);

  useEffect(() => {
    let alive = true;
    void fetchAuthStatus().then((next) => {
      if (alive && next?.authenticated) setStatus(next);
    });
    return () => {
      alive = false;
    };
  }, []);

  const active = isOpen(navigation, STUDENT_ACCOUNT_PATH);
  return (
    <Link
      href={STUDENT_ACCOUNT_PATH}
      prefetch={false}
      onClick={(event) => navigation.start(STUDENT_ACCOUNT_PATH, event)}
      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] transition-colors ${
        active
          ? "bg-[var(--accent)] font-medium text-[var(--foreground)]"
          : "text-[var(--muted-foreground)] hover:bg-background/50 hover:text-[var(--foreground)] active:bg-background/50"
      }`}
    >
      {/* 头像晚一点到，先把它的位置留着，名字不会往右跳。 */}
      <span className="h-[18px] w-[18px] shrink-0">
        {status?.username ? (
          <UserAvatar
            username={status.username}
            userId={status.user_id}
            avatar={status.avatar}
            role={status.role}
            size={18}
            suppressTitle
          />
        ) : null}
      </span>
      <span className="min-w-0 flex-1 truncate">{status?.username ?? t("My account")}</span>
      <span className="shrink-0 text-[11px] text-[var(--muted-foreground)]">{t("Account")}</span>
    </Link>
  );
}

function MistakesLink({ navigation }: { navigation: PendingNavigation }) {
  const { t } = useTranslation();
  const active = isOpen(navigation, STUDENT_MISTAKES_PATH);
  return (
    <Link
      href={STUDENT_MISTAKES_PATH}
      prefetch={false}
      onClick={(event) => navigation.start(STUDENT_MISTAKES_PATH, event)}
      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 transition-colors ${
        active
          ? "bg-[var(--accent)]"
          : "hover:bg-background/60 active:bg-background/60"
      }`}
    >
      <BookMarked size={17} strokeWidth={1.7} className="shrink-0 text-[var(--foreground)]" />
      <span className="min-w-0">
        <span className="block truncate text-[14px] font-medium text-[var(--foreground)]">
          {t("Mistake book")}
        </span>
        <span className="block truncate text-[11.5px] text-[var(--muted-foreground)]">
          {t("Go over what you got wrong")}
        </span>
      </span>
    </Link>
  );
}

const chatPath = (sessionId: string) => `${STUDENT_HOME}/${encodeURIComponent(sessionId)}`;

/**
 * The student's whole navigation: three ways to start a chat, the chats so far,
 * the quota and the account. Nothing else is listed, and nothing here reads the
 * product's other modules — the shell is an allowlist, not a filtered copy of
 * the full sidebar.
 */
export function StudentSidebarShell({
  sessions = [],
  activeSessionId = null,
  loadingSessions = false,
  sessionsFailed = false,
  onRetrySessions,
  onSelectSession,
  onRenameSession,
  onDeleteSession,
  onStartMode,
  onNewChat,
}: SidebarShellProps) {
  const { t } = useTranslation();
  const drawer = useSidebarDrawer();
  const navigation = usePendingNavigation();
  const modes = studentModes(t);

  const startMode = (capability: string) => {
    navigation.cancel();
    drawer?.close();
    if (onStartMode) onStartMode(capability);
    else onNewChat?.();
  };

  const history = sessions.filter(
    (session) =>
      !session.preferences?.archived && !session.preferences?.parent_session_id,
  );

  return (
    <aside className="relative flex h-dvh w-[272px] max-w-[85vw] shrink-0 flex-col bg-[var(--secondary)]">
      <div className="flex h-[52px] shrink-0 items-center px-4">
        <Link
          href={STUDENT_HOME}
          prefetch={false}
          onClick={() => {
            navigation.cancel();
            drawer?.close();
          }}
          aria-label={t("DeepTutor")}
          className="flex items-center gap-1.5"
        >
          <Image
            src="/brand/color-logo.png"
            alt=""
            width={22}
            height={22}
            className="h-[22px] w-[22px]"
          />
          <Image
            src="/brand/color-word.png"
            alt=""
            width={1200}
            height={310}
            priority
            // 画出来只有 85px 宽。不写 sizes 时 Next 会预加载 1200px 宽的那张（66KB），慢手机上白白占带宽。
            sizes="96px"
            className="h-[22px] w-auto"
          />
        </Link>
      </div>

      <nav aria-label={t("Study modes")} className="shrink-0 space-y-1 px-2 pb-2">
        {modes.map((mode) => (
          <button
            key={mode.capability || "chat"}
            type="button"
            onClick={() => startMode(mode.capability)}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors hover:bg-background/60 active:bg-background/60"
          >
            <mode.icon size={17} strokeWidth={1.7} className="shrink-0 text-foreground/80" />
            <span className="min-w-0">
              <span className="block truncate text-[14px] font-medium text-[var(--foreground)]">
                {mode.label}
              </span>
              <span className="block truncate text-[11.5px] text-[var(--muted-foreground)]">
                {mode.hint}
              </span>
            </span>
          </button>
        ))}
        <MistakesLink navigation={navigation} />
      </nav>

      <section
        aria-label={t("History")}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-border/40 px-2 pb-2 pt-2"
      >
        <div className="mb-1 px-2 text-xs text-[var(--muted-foreground)]">{t("History")}</div>
        {sessionsFailed && !loadingSessions ? (
          <div role="alert" className="space-y-1.5 px-2 py-2 text-[12.5px] text-[var(--muted-foreground)]">
            <p>{t("Your chats could not be loaded. They are still there.")}</p>
            <button
              type="button"
              onClick={() => void onRetrySessions?.()}
              className="min-h-11 underline underline-offset-2 hover:text-[var(--foreground)] sm:min-h-0"
            >
              {t("Retry")}
            </button>
          </div>
        ) : onSelectSession && onRenameSession && onDeleteSession ? (
          <SessionList
            sessions={history}
            activeSessionId={activeSessionId}
            loading={loadingSessions}
            compact
            openingSessionId={
              history.find((session) => navigation.pending === chatPath(session.session_id))
                ?.session_id ?? null
            }
            onSelect={(sessionId) => {
              navigation.start(chatPath(sessionId));
              return onSelectSession(sessionId);
            }}
            onRename={onRenameSession}
            onDelete={onDeleteSession}
          />
        ) : null}
      </section>

      <div className="shrink-0 space-y-2 border-t border-border/40 px-2 py-2">
        <QuotaCard />
        <AccountLink navigation={navigation} />
        {/* 退出按钮要等登录状态才出现，先留好一行，不把上面两块往上顶。 */}
        <div className="min-h-9">
          <LogoutButton />
        </div>
      </div>
    </aside>
  );
}
