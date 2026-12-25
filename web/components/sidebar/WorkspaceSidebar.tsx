"use client";

import { activeWorkspaceId, navigateTask, workspaceIdOf } from "@/lib/workspace-scope";
import { sessionWorkspaceId } from "@/lib/session-api";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { LayoutSidebarShell } from "@/features/ui-layout/slots";
import { reconcileUnread } from "@/lib/session-unread";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { AdminLink } from "@/components/auth/AdminLink";
import { ProfileLink } from "@/components/auth/ProfileLink";
import { useChatStateAdapter } from "@/features/chat/ChatStateAdapter";
import { useShellFeatures } from "@/features/student-shell/features";
import {
  deleteSession,
  listAllSessions,
  updateSessionOrganization,
  updateSessionTitle,
  type SessionOrganizationPatch,
  type SessionSummary,
} from "@/lib/session-api";
import {
  fetchReadingCollectionIndex,
  type ReadingCollectionLabel,
} from "@/lib/reading-workspace-api";
import {
  fetchMasteryTopicIndex,
  type MasteryTopicLabel,
} from "@/lib/learning-api";
import { readingWorkspaceIdOf, sessionRoute } from "@/lib/mastery-session";
import { readingCollectionRoute } from "@/lib/learning-routes";
import { fetchSessionEarly } from "@/lib/session-early-fetch";
import { subscribeSessionChanges } from "@/lib/session-events";
import { notify } from "@/lib/notifications";
import { useConfirm } from "@/components/ui/useConfirm";
import { whenIdle } from "@/lib/when-idle";

// 聊天状态每来一段字就变一次，这个组件会跟着重跑；侧栏本身只在给它的东西真的变了时才重画。
const SidebarView = memo(LayoutSidebarShell);

const accountFooter = (collapsed: boolean) => (
  <>
    <ProfileLink collapsed={collapsed} />
    <AdminLink collapsed={collapsed} />
    <LogoutButton collapsed={collapsed} />
  </>
);

export default function WorkspaceSidebar() {
  const { t } = useTranslation();
  const router = useRouter();
  const {
    newSession,
    configureSession,
    cancelSessionTurn,
    selectedSessionId,
    sessionStatuses,
    sidebarRefreshToken,
  } = useChatStateAdapter();
  // A student's sidebar has no mastery or reading groups, and those listings are
  // closed to the account, so they are not requested at all.
  const { student } = useShellFeatures();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [masteryTopics, setMasteryTopics] = useState<MasteryTopicLabel[]>([]);
  const [readingCollections, setReadingCollections] = useState<
    ReadingCollectionLabel[]
  >([]);
  // Loading from the first frame: an empty list that has not been read yet is
  // not "No conversations yet", and neither is one that failed to load.
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [sessionsFailed, setSessionsFailed] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const hasLoadedSessionsRef = useRef(false);
  const refreshRequestRef = useRef(0);
  const selectedSessionIdRef = useRef(selectedSessionId);
  useLayoutEffect(() => {
    selectedSessionIdRef.current = selectedSessionId;
    return () => { selectedSessionIdRef.current = null; };
  }, [selectedSessionId]);

  const refreshSessions = useCallback(async () => {
    const request = ++refreshRequestRef.current;
    if (!hasLoadedSessionsRef.current) {
      setLoadingSessions(true);
    }
    try {
      // Only this workspace's conversations: switching workspace is switching
      // stores. Topic labels only name a group heading, so a failure to load
      // them must not cost the session list.
      const [nextSessions, nextTopics, nextCollections] =
        await Promise.all([
          listAllSessions({ force: true }),
          student
            ? Promise.resolve([] as MasteryTopicLabel[])
            : fetchMasteryTopicIndex().catch(() => [] as MasteryTopicLabel[]),
          student
            ? Promise.resolve([] as ReadingCollectionLabel[])
            : fetchReadingCollectionIndex().catch(() => [] as ReadingCollectionLabel[]),
        ]);
      if (request !== refreshRequestRef.current) return;
      setSessions(nextSessions);
      setMasteryTopics(nextTopics);
      setReadingCollections(nextCollections);
      hasLoadedSessionsRef.current = true;
      setSessionsFailed(false);
    } catch (error) {
      console.error("Failed to load sessions", error);
      if (request === refreshRequestRef.current) {
        setSessionsFailed(!hasLoadedSessionsRef.current);
      }
    } finally {
      if (request === refreshRequestRef.current) setLoadingSessions(false);
    }
  }, [student]);

  // First mount shows the skeleton; subsequent refreshes triggered by
  // ``sidebarRefreshToken`` (STREAM_END, server-side session bind,
  // turn deletion) silently swap in the new list. Resetting the ref
  // each refresh briefly re-renders the loading skeleton, which the
  // user perceives as a flicker on every message send / Answer Now.
  useEffect(() => {
    void refreshSessions();
  }, [refreshSessions, sidebarRefreshToken]);

  // The token above covers mutations made through the chat runtime. A restore
  // from Settings › Archive, or a delete from another surface, arrives on the
  // bus instead.
  useEffect(
    () => subscribeSessionChanges(() => void refreshSessions()),
    [refreshSessions],
  );

  // What the runtime knows about turns in flight, folded onto the server's
  // list so a row's avatar spins for the turn it is actually running.
  //
  // ``sessionStatuses`` holds running sessions only, which is why it doubles as
  // the "streaming right now" set the sidebar orders by. That set is the
  // client's own view on purpose: a persisted ``status`` of "running" outlives
  // the turn that wrote it whenever a turn dies without a terminal event, and
  // ordering by it would nail a long-dead conversation to the top.
  const liveSessions = useMemo(
    () =>
      sessions.map((session) => {
        const runtime = sessionStatuses[session.session_id];
        return runtime
          ? {
              ...session,
              status: runtime.status,
              active_turn_id: runtime.activeTurnId || session.active_turn_id,
            }
          : session;
      }),
    [sessionStatuses, sessions],
  );
  const liveSessionIds = useMemo(
    () => new Set(Object.keys(sessionStatuses)),
    [sessionStatuses],
  );

  // Track which sessions finished while the reader was elsewhere. This lives
  // here rather than in a list component because the lists unmount as the
  // reader moves between surfaces, and because this is where the runtime
  // status map — the only honest source for "still running" — is held.
  useEffect(() => {
    reconcileUnread(liveSessionIds, selectedSessionId);
  }, [liveSessionIds, selectedSessionId]);

  // Starting a new chat must NOT touch whatever else is running.
  //
  // This used to call `cancelStreamingTurn()` first, on the reasoning that a
  // fresh chat should not "inherit" a still-running turn. It cannot: that
  // function cancels the *currently selected* session's turn — sending
  // `cancel_turn` to the backend and dropping its socket — so opening a new
  // chat killed the answer you had just asked for in the previous one. Ask a
  // question, start another chat, and the first conversation was left with
  // your message and no reply, permanently.
  //
  // Nothing was needed in its place. `selectFreshDraft` keys the new draft
  // separately and leaves the old entry in the map — it even refuses to evict
  // sessions whose status is `running`, which is the architecture stating
  // outright that background conversations are meant to keep going.
  const handleNewChat = useCallback(() => {
    newSession({ workspaceId: activeWorkspaceId() || null });
    navigateTask("/chat", router.push);
  }, [newSession, router]);

  // The student shell's three entries are the same page in different modes:
  // a fresh draft that already carries the mode, so nothing else needs picking.
  const handleStartMode = useCallback(
    (capability: string) => {
      newSession({
        workspaceId: activeWorkspaceId() || null,
        capability: capability || null,
      });
      navigateTask("/chat", router.push);
    },
    [newSession, router],
  );

  // A study conversation opens on its own path, not in the main chat: the
  // outline, the waypoint header and the tutor's own composer are the context
  // it was held in, and /chat would drop all three.
  const handleSelectSession = useCallback(
    async (sessionId: string) => {
      const session = sessions.find((item) => item.session_id === sessionId);
      const route = session ? sessionRoute(session) : `/chat/${sessionId}`;
      const { pathname, searchParams } = new URL(route, window.location.origin);
      const workspace = workspaceIdOf(searchParams);
      // 这个标签页正看着它出字的，不提前取：等页面打开时回答可能已经写完了，手里这份还是没写完的。
      if (
        pathname.startsWith("/chat/") &&
        pathname !== window.location.pathname &&
        !sessionStatuses[sessionId] &&
        (workspace === null || workspace === activeWorkspaceId())
      )
        fetchSessionEarly(sessionId);
      navigateTask(route, router.push);
    },
    [router, sessionStatuses, sessions],
  );

  // 空着没事时先把最近一次对话的页面取好：点开它少等一个来回，第一次打开别的对话也不用再等
  // 页面代码。只取页面，不取对话内容。
  const latestRoute = sessions.length ? sessionRoute(sessions[0]) : null;
  useEffect(() => {
    if (!latestRoute?.startsWith("/chat/")) return;
    return whenIdle(() => router.prefetch(latestRoute, { kind: "full" as PrefetchKind }));
  }, [latestRoute, router]);

  const handleRenameSession = useCallback(
    async (sessionId: string, title: string) => {
      const updated = await updateSessionTitle(sessionId, title, sessionWorkspaceId(sessions.find(item => item.session_id === sessionId)));
      setSessions((prev) =>
        prev.map((session) =>
          session.session_id === sessionId
            ? {
                ...session,
                title: updated.title,
                updated_at: updated.updated_at,
              }
            : session,
        ),
      );
    },
    [sessions],
  );

  const handleDeleteSession = useCallback(
    async (sessionId: string) => {
      const confirmed = await confirm({
        title: t("Delete chat"),
        body: t("Permanently delete this chat and its tutor threads? This cannot be undone."),
        confirmLabel: t("Delete"),
        tone: "danger",
      });
      if (!confirmed) return;
      const deleted = sessions.find(item => item.session_id === sessionId);
      try {
        await deleteSession(sessionId, sessionWorkspaceId(deleted));
      } catch (error) {
        notify(error instanceof Error ? error.message : t("Couldn't delete this chat"), { tone: "error" });
        return;
      }
      setSessions((prev) =>
        prev.filter((session) => session.session_id !== sessionId),
      );
      if (selectedSessionIdRef.current === sessionId) {
        cancelSessionTurn(sessionId);
        newSession({ workspaceId: activeWorkspaceId() || null });
        // A reading conversation was open beside its material; deleting it
        // should leave the reader on that material, not throw them to /chat.
        const readingId = deleted ? readingWorkspaceIdOf(deleted) : "";
        navigateTask(
          readingId
            ? readingCollectionRoute(readingId, sessionWorkspaceId(deleted))
            : "/chat",
          router.push,
        );
      }
    },
    [cancelSessionTurn, confirm, newSession, router, t, sessions],
  );

  const handleOrganizeSession = useCallback(
    async (sessionId: string, patch: SessionOrganizationPatch) => {
      const updated = await updateSessionOrganization(sessionId, patch, sessionWorkspaceId(sessions.find(item => item.session_id === sessionId)));
      if ("workspace_id" in patch) {
        configureSession({ workspaceId: updated.preferences?.workspace_id ?? null }, sessionId);
        if (selectedSessionId === sessionId) {
          navigateTask(sessionRoute({ ...sessions.find(row => row.session_id === sessionId)!,
            preferences: updated.preferences, content_workspace_id: updated.preferences?.workspace_id || "" }), router.push);
        }
      }
      // A conversation moved to another workspace has left this list.
      const movedAway = "workspace_id" in patch &&
        (updated.preferences?.workspace_id || "") !== activeWorkspaceId();
      setSessions((previous) =>
        movedAway
          ? previous.filter((session) => session.session_id !== sessionId)
          : previous.map((session) =>
              session.session_id === sessionId
                ? { ...session, updated_at: updated.updated_at, preferences: updated.preferences }
                : session,
            ),
      );
    },
    [configureSession, sessions, selectedSessionId, router],
  );

  return (
    <>
    <SidebarView
      showSessions
      sessions={liveSessions}
      liveSessionIds={liveSessionIds}
      masteryTopics={masteryTopics}
      readingCollections={readingCollections}
      activeSessionId={selectedSessionId}
      loadingSessions={loadingSessions}
      sessionsFailed={sessionsFailed}
      onRetrySessions={refreshSessions}
      onNewChat={handleNewChat}
      onStartMode={handleStartMode}
      onSelectSession={handleSelectSession}
      onRenameSession={handleRenameSession}
      onDeleteSession={handleDeleteSession}
      onOrganizeSession={handleOrganizeSession}
      footerSlot={accountFooter}
    />
    {confirmDialog}
    </>
  );
}
