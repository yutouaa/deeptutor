import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  router: { push: vi.fn(), prefetch: vi.fn() },
  statuses: {} as Record<string, object>,
  select: undefined as undefined | ((sessionId: string) => Promise<void>),
}));

vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
vi.mock("@/lib/session-api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getSession: mocks.getSession,
  listAllSessions: () =>
    Promise.resolve(
      ["newest", "older"].map((id) => ({
        session_id: id,
        title: id,
        updated_at: 1,
        created_at: 1,
        status: "completed",
        preferences: {},
        content_workspace_id: "",
      })),
    ),
}));
vi.mock("@/features/chat/ChatStateAdapter", () => ({
  useChatStateAdapter: () => ({
    selectedSessionId: null,
    sessionStatuses: mocks.statuses,
    sidebarRefreshToken: 0,
  }),
}));
vi.mock("@/features/ui-layout/slots", () => ({
  LayoutSidebarShell: (props: { onSelectSession: typeof mocks.select }) => {
    mocks.select = props.onSelectSession;
    return null;
  },
}));

import WorkspaceSidebar from "@/components/sidebar/WorkspaceSidebar";
import { fetchSessionEarly, takeEarlySession } from "@/lib/session-early-fetch";

const still = () => new AbortController().signal;
/** 下一次取对话先不回来；`signal` 是那次请求带的。 */
const slow = () => {
  let arrive!: (detail: object) => void;
  const call = mocks.getSession.mock.calls.length;
  mocks.getSession.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
  return { arrive, signal: () => mocks.getSession.mock.calls[call][1] as AbortSignal };
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}", { status: 404 }))));
  mocks.getSession.mockReset().mockImplementation((id: string) => Promise.resolve({ session_id: id }));
  mocks.router.push.mockReset();
  mocks.router.prefetch.mockReset();
  mocks.statuses = {};
  takeEarlySession("", still());
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("提前取的对话", () => {
  it("只给打开它的那一次用，用过就没有了", async () => {
    fetchSessionEarly("a");
    await expect(takeEarlySession("a", still())).resolves.toEqual({ session_id: "a" });
    expect(takeEarlySession("a", still())).toBeUndefined();
  });

  it("取到之后放久了就不用；还在路上的，多久都接着等它", async () => {
    vi.useFakeTimers();
    fetchSessionEarly("a");
    await vi.advanceTimersByTimeAsync(6_000);
    expect(takeEarlySession("a", still())).toBeUndefined();

    const { arrive } = slow();
    fetchSessionEarly("a");
    await vi.advanceTimersByTimeAsync(20_000);
    const waiting = takeEarlySession("a", still());
    arrive({ session_id: "a" });
    await expect(waiting).resolves.toEqual({ session_id: "a" });
  });

  it("改点了另一段、打开的不是它、页面不等了：都把路上的那份停掉，不和要看的抢网络", async () => {
    const first = slow();
    fetchSessionEarly("a");
    fetchSessionEarly("a"); // 连点两下只取一次
    expect(mocks.getSession).toHaveBeenCalledTimes(1);

    const second = slow();
    fetchSessionEarly("b");
    expect(first.signal().aborted).toBe(true);
    expect(takeEarlySession("c", still())).toBeUndefined();
    expect(second.signal().aborted).toBe(true);

    const third = slow();
    fetchSessionEarly("a");
    const page = new AbortController();
    void takeEarlySession("a", page.signal);
    expect(third.signal().aborted).toBe(false);
    page.abort();
    expect(third.signal().aborted).toBe(true);
  });

  it("没取到：正等着的页面会知道，还没来等的就当没取过，页面自己再取", async () => {
    mocks.getSession.mockRejectedValue(new Error("offline"));
    fetchSessionEarly("a");
    await expect(takeEarlySession("a", still())).rejects.toThrow("offline");

    fetchSessionEarly("a");
    await act(async () => undefined);
    expect(takeEarlySession("a", still())).toBeUndefined();
  });
});

describe("侧栏里点一段对话", () => {
  const mount = async () => {
    await act(async () => render(<WorkspaceSidebar />));
    return act(async () => mocks.select?.("older"));
  };

  it("换页面的同时就去取它的内容", async () => {
    await mount();
    expect(mocks.router.push).toHaveBeenCalledWith(expect.stringMatching(/^\/chat\/older/));
    expect(mocks.getSession.mock.calls).toEqual([["older", expect.any(AbortSignal)]]);
    await expect(takeEarlySession("older", still())).resolves.toEqual({ session_id: "older" });
  });

  it("点的就是正开着的这段：不会重新打开，也就不去取", async () => {
    window.history.replaceState(null, "", "/chat/older");
    await mount();
    expect(mocks.getSession).not.toHaveBeenCalled();
  });

  it("这个标签页正看着它出字：等页面打开再取，免得把刚写完的回答换成没写完的", async () => {
    mocks.statuses = { older: { status: "running" } };
    await mount();
    expect(mocks.router.push).toHaveBeenCalled();
    expect(mocks.getSession).not.toHaveBeenCalled();
  });

  it("空着的时候只预先取最近一次对话的页面，不取对话内容", async () => {
    vi.stubGlobal("requestIdleCallback", (run: () => void) => setTimeout(run, 0));
    vi.stubGlobal("cancelIdleCallback", clearTimeout);
    await act(async () => render(<WorkspaceSidebar />));
    await waitFor(() => expect(mocks.router.prefetch).toHaveBeenCalledTimes(1));
    expect(mocks.router.prefetch.mock.calls[0]).toEqual([
      expect.stringMatching(/^\/chat\/newest/),
      { kind: "full" },
    ]);
    expect(mocks.getSession).not.toHaveBeenCalled();
  });
});
