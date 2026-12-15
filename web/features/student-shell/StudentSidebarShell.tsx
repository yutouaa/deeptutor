"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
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

function AccountLink() {
  const { t } = useTranslation();
  const pathname = usePathname();
  const drawer = useSidebarDrawer();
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

  const active = pathname.startsWith(STUDENT_ACCOUNT_PATH);
  return (
    <Link
      href={STUDENT_ACCOUNT_PATH}
      prefetch={false}
      onClick={() => drawer?.close()}
      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] transition-colors ${
        active
          ? "bg-[var(--accent)] font-medium text-[var(--foreground)]"
          : "text-[var(--muted-foreground)] hover:bg-[var(--background)]/50 hover:text-[var(--foreground)]"
      }`}
    >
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
      <span className="min-w-0 flex-1 truncate">{status?.username ?? t("My account")}</span>
      <span className="shrink-0 text-[11px] text-[var(--muted-foreground)]">{t("Account")}</span>
    </Link>
  );
}

function MistakesLink() {
  const { t } = useTranslation();
  const pathname = usePathname();
  const drawer = useSidebarDrawer();
  const active = pathname.startsWith(STUDENT_MISTAKES_PATH);
  return (
    <Link
      href={STUDENT_MISTAKES_PATH}
      prefetch={false}
      onClick={() => drawer?.close()}
      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 transition-colors ${
        active
          ? "bg-[var(--accent)]"
          : "hover:bg-[color-mix(in_srgb,var(--background)_60%,transparent)]"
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
  onSelectSession,
  onRenameSession,
  onDeleteSession,
  onStartMode,
  onNewChat,
}: SidebarShellProps) {
  const { t } = useTranslation();
  const drawer = useSidebarDrawer();
  const modes = studentModes(t);

  const startMode = (capability: string) => {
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
          onClick={() => drawer?.close()}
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
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors hover:bg-[var(--background)]/60"
          >
            <mode.icon size={17} strokeWidth={1.7} className="shrink-0 text-[var(--foreground)]/80" />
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
        <MistakesLink />
      </nav>

      <section
        aria-label={t("History")}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-border/40 px-2 pb-2 pt-2"
      >
        <div className="mb-1 px-2 text-xs text-[var(--muted-foreground)]">{t("History")}</div>
        {onSelectSession && onRenameSession && onDeleteSession ? (
          <SessionList
            sessions={history}
            activeSessionId={activeSessionId}
            loading={loadingSessions}
            compact
            onSelect={(sessionId) => {
              drawer?.close();
              return onSelectSession(sessionId);
            }}
            onRename={onRenameSession}
            onDelete={onDeleteSession}
          />
        ) : null}
      </section>

      <div className="shrink-0 space-y-2 border-t border-border/40 px-2 py-2">
        <QuotaCard />
        <AccountLink />
        <LogoutButton />
      </div>
    </aside>
  );
}
