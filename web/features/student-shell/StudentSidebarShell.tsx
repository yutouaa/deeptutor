"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { BookMarked, ChevronsLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import SessionList from "@/components/SessionList";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { useSidebarDrawer } from "@/components/layout/AppShell";
import { UserAvatar } from "@/components/UserAvatar";
import { useAppShell } from "@/context/AppShellContext";
import type { SidebarShellProps } from "@/features/ui-layout/types";
import { useDevice } from "@/hooks/useDevice";
import { fetchAuthStatus, type AuthStatus } from "@/lib/auth";
import { cn } from "@/shared/ui/styles";
import Tooltip from "@/shared/ui/Tooltip";
import { QuotaCard, QuotaProvider } from "./QuotaCard";
import { StudentRail } from "./StudentRail";
import { studentModes } from "./modes";
import { isOpen, usePendingNavigation, type PendingNavigation } from "./pending-navigation";
import { STUDENT_ACCOUNT_PATH, STUDENT_HOME, STUDENT_MISTAKES_PATH } from "./routes";

function useSignedInAccount(): AuthStatus | null {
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
  return status;
}

function AccountLink({
  status,
  navigation,
}: {
  status: AuthStatus | null;
  navigation: PendingNavigation;
}) {
  const { t } = useTranslation();

  const active = isOpen(navigation, STUDENT_ACCOUNT_PATH);
  return (
    <Link
      href={STUDENT_ACCOUNT_PATH}
      prefetch={false}
      onClick={(event) => navigation.start(STUDENT_ACCOUNT_PATH, event)}
      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] transition-colors [@media(hover:none)]:min-h-11 ${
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
      <span className="shrink-0 text-[11px] text-[var(--muted-foreground)] md:[@media(max-height:780px)]:hidden">
        {t("Account")}
      </span>
    </Link>
  );
}

/**
 * 每一项下面那行小字。屏幕矮的时候（平板横过来只有 670 到 760 高，电脑上矮窗口也一样）不画：
 * 四行小字、两行额度占掉的地方，正好是历史记录少掉的那几条。
 */
const HINT =
  "block truncate text-[11.5px] text-[var(--muted-foreground)] md:[@media(max-height:780px)]:hidden";

function MistakesLink({ navigation }: { navigation: PendingNavigation }) {
  const { t } = useTranslation();
  const active = isOpen(navigation, STUDENT_MISTAKES_PATH);
  return (
    <Link
      href={STUDENT_MISTAKES_PATH}
      prefetch={false}
      onClick={(event) => navigation.start(STUDENT_MISTAKES_PATH, event)}
      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 transition-colors [@media(hover:none)]:min-h-11 ${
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
        <span className={HINT}>{t("Go over what you got wrong")}</span>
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
 *
 * 三种宽度，断点和 `useDevice` 一致：
 * - 手机（< 768）：外壳（AppShell）把整个侧栏当抽屉，这里只画侧栏本身；
 * - 平板竖着拿（768 到 1023，13 寸的竖着就有 1024，算下面一种）：左边留一条 60px 的窄条，和官方收起后的侧栏一样宽，正文多出
 *   两百多像素；点展开，完整的侧栏盖在正文上面滑出来，换页或点旁边就收；
 * - 平板横着拿和电脑（>= 1024）：完整的侧栏一直在，可以收成同一条窄条，选择会记住。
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
  const { isTablet, isDesktop } = useDevice();
  const { sidebarCollapsed, setSidebarCollapsed } = useAppShell();
  const [overlayOpen, setOverlayOpen] = useState(false);
  const close = useCallback(() => {
    drawer?.close();
    setOverlayOpen(false);
  }, [drawer, setOverlayOpen]);
  const navigation = usePendingNavigation(close);
  const status = useSignedInAccount();
  const modes = studentModes(t);

  // 换了页，或者把平板横了过来：盖在上面的侧栏收掉（写法和 AppShell 的抽屉一样，
  // 在渲染时比较，新页面不会先被盖住一帧）。
  const [seenPathname, setSeenPathname] = useState(navigation.pathname);
  if (seenPathname !== navigation.pathname) {
    setSeenPathname(navigation.pathname);
    setOverlayOpen(false);
  }
  if (overlayOpen && !isTablet) setOverlayOpen(false);

  const collapsed = isDesktop && sidebarCollapsed;

  // 用键盘展开或收起时，按下的那个按钮随即不见了，焦点要跟到另一边对应的按钮上，不然下一次
  // Tab 就跳到正文里去了。手指点的不动焦点：没有用处，还会弹出按钮的提示。
  const expandRef = useRef<HTMLButtonElement>(null);
  const collapseRef = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef<"expand" | "collapse" | null>(null);
  useEffect(() => {
    const target = moveFocus.current === "expand" ? expandRef.current : collapseRef.current;
    if (moveFocus.current) target?.focus({ preventScroll: true });
    moveFocus.current = null;
  }, [overlayOpen, collapsed]);

  const expand = (event: MouseEvent) => {
    if (event.detail === 0) moveFocus.current = "collapse";
    if (isTablet) setOverlayOpen(true);
    else setSidebarCollapsed(false);
  };
  const collapse = (event: MouseEvent) => {
    if (event.detail === 0) moveFocus.current = "expand";
    if (isTablet) setOverlayOpen(false);
    else setSidebarCollapsed(true);
  };

  useEffect(() => {
    if (!overlayOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      moveFocus.current = "expand";
      setOverlayOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [overlayOpen]);

  const goHome = () => {
    navigation.cancel();
    close();
  };

  const startMode = (capability: string) => {
    navigation.cancel();
    close();
    if (onStartMode) onStartMode(capability);
    else onNewChat?.();
  };

  const history = sessions.filter(
    (session) =>
      !session.preferences?.archived && !session.preferences?.parent_session_id,
  );

  const panel = (
    <aside
      key="panel"
      inert={isTablet && !overlayOpen ? true : undefined}
      className={cn(
        "relative flex h-dvh w-[272px] max-w-[85vw] shrink-0 flex-col bg-[var(--secondary)]",
        // 盖在正文上时底下垫一层不透明的底色：深色玻璃主题的侧栏颜色是半透明的，字会叠在一起。
        "max-lg:bg-[var(--background)] max-lg:bg-[image:linear-gradient(var(--secondary),var(--secondary))]",
        // 手机横过来只有 390 高，历史记录分不到地方：整个侧栏一起滚。
        "[@media(max-height:500px)]:overflow-y-auto",
        // 和 AppShell 手机抽屉同一套动作：200ms 滑进来，收起后不可见、点不到。
        // 打开时 visibility 不参与过渡，不然头一帧还是「不可见」，焦点放不进来。
        isTablet && "fixed inset-y-0 left-0 z-50 shadow-xl duration-200 ease-out",
        isTablet &&
          (overlayOpen
            ? "transition-transform"
            : "invisible -translate-x-full transition-[transform,visibility]"),
      )}
    >
      <div className="flex h-[52px] shrink-0 items-center justify-between pl-4 pr-2">
        <Link
          href={STUDENT_HOME}
          prefetch={false}
          onClick={goHome}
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
        {isTablet || isDesktop ? (
          <Tooltip label={t("Collapse sidebar")} side="bottom">
            <button
              ref={collapseRef}
              type="button"
              onClick={collapse}
              aria-label={t("Collapse sidebar")}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted-foreground)] transition-colors hover:bg-background/60 hover:text-[var(--foreground)] active:bg-background/60 [@media(hover:none)]:h-11 [@media(hover:none)]:w-11"
            >
              <ChevronsLeft size={17} strokeWidth={1.6} />
            </button>
          </Tooltip>
        ) : null}
      </div>

      <nav aria-label={t("Study modes")} className="shrink-0 space-y-1 px-2 pb-2">
        {modes.map((mode) => (
          <button
            key={mode.capability || "chat"}
            type="button"
            onClick={() => startMode(mode.capability)}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors [@media(hover:none)]:min-h-11 hover:bg-background/60 active:bg-background/60"
          >
            <mode.icon size={17} strokeWidth={1.7} className="shrink-0 text-foreground/80" />
            <span className="min-w-0">
              <span className="block truncate text-[14px] font-medium text-[var(--foreground)]">
                {mode.label}
              </span>
              <span className={HINT}>{mode.hint}</span>
            </span>
          </button>
        ))}
        <MistakesLink navigation={navigation} />
      </nav>

      <section
        aria-label={t("History")}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-border/40 px-2 pb-2 pt-2 [@media(max-height:500px)]:flex-none [@media(max-height:500px)]:overflow-visible"
      >
        <div className="mb-1 px-2 text-xs text-[var(--muted-foreground)]">{t("History")}</div>
        {sessionsFailed && !loadingSessions ? (
          <div role="alert" className="space-y-1.5 px-2 py-2 text-[12.5px] text-[var(--muted-foreground)]">
            <p>{t("Your chats could not be loaded. They are still there.")}</p>
            <button
              type="button"
              onClick={() => void onRetrySessions?.()}
              className="min-h-11 underline underline-offset-2 hover:text-[var(--foreground)] sm:[@media(hover:hover)]:min-h-0"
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
        {/* 屏幕矮时账号和退出并成一行，头像旁边的「账号」两个字让给「退出登录」。 */}
        <div className="space-y-2 md:[@media(max-height:780px)]:flex md:[@media(max-height:780px)]:items-center md:[@media(max-height:780px)]:gap-1 md:[@media(max-height:780px)]:space-y-0">
          <div className="min-w-0 flex-1">
            <AccountLink status={status} navigation={navigation} />
          </div>
          {/* 退出按钮要等登录状态才出现，先留好一行，不把上面两块往上顶。 */}
          <div className="min-h-9 shrink-0 [@media(hover:none)]:min-h-11 [&>button]:whitespace-nowrap [@media(hover:none)]:[&>button]:min-h-11">
            <LogoutButton />
          </div>
        </div>
      </div>
    </aside>
  );

  return (
    <QuotaProvider>
      {isTablet || collapsed ? (
        <StudentRail
          key="rail"
          modes={modes}
          status={status}
          navigation={navigation}
          covered={overlayOpen}
          onHome={goHome}
          onStartMode={startMode}
          onExpand={expand}
          expandRef={expandRef}
        />
      ) : null}
      {isTablet ? (
        <div
          key="scrim"
          aria-hidden
          onClick={close}
          className={cn(
            "fixed inset-0 z-40 bg-black/40 transition-opacity duration-200 ease-out",
            overlayOpen ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        />
      ) : null}
      {collapsed ? null : panel}
    </QuotaProvider>
  );
}
