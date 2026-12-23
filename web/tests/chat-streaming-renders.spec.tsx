import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SessionAvatar } from "@/components/sidebar/SessionAvatar";
import WorkspaceSidebar from "@/components/sidebar/WorkspaceSidebar";
import { TurnNavigator } from "@/components/chat/home/TurnNavigator";
import {
  ChatStateAdapterProvider,
  useChatStateAdapter,
} from "@/features/chat/ChatStateAdapter";
import { initI18n } from "@/i18n/init";
import type { ChatOutlineEntry } from "@/lib/chat-outline";

initI18n("en");

// 回答时每来一段字，整页状态都会变一次。这里钉住：和这段字无关的部分不跟着重画。
const mocks = vi.hoisted(() => ({
  emit: undefined as undefined | ((event: Record<string, unknown>) => void),
  sidebar: [] as Array<{ liveSessionIds?: ReadonlySet<string> }>,
}));
vi.mock("@/features/chat/transport/UnifiedTurnClient", () => ({
  UnifiedTurnClient: class {
    connected = true;
    constructor(emit: typeof mocks.emit) {
      mocks.emit = emit;
    }
    connect() {}
    disconnect() {}
    send() {}
    setResumeState() {}
  },
}));
vi.mock("next/navigation", async (importOriginal) => {
  const router = { push: vi.fn(), replace: vi.fn() };
  return { ...(await importOriginal<object>()), useRouter: () => router };
});
vi.mock("@/features/ui-layout/slots", () => ({
  LayoutSidebarShell: (props: { liveSessionIds?: ReadonlySet<string> }) => {
    mocks.sidebar.push(props);
    return null;
  },
}));
vi.mock("@/lib/session-api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listAllSessions: () => Promise.resolve([]),
}));
vi.mock("@/lib/task-board-store", () => ({ useTaskBoard: () => ({ board: null }) }));

beforeEach(() => {
  mocks.sidebar.length = 0;
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}", { status: 404 }))));
});

function Page() {
  const { state, sendMessage } = useChatStateAdapter();
  return (
    <>
      <button onClick={() => sendMessage("Hello")}>Send</button>
      <p data-testid="answer">{state.messages.at(-1)?.content}</p>
    </>
  );
}

const event = (type: string, seq: number, content = "", metadata: object = {}) => ({
  type,
  source: "chat",
  stage: "responding",
  content,
  session_id: "session-live",
  turn_id: "turn-live",
  seq,
  timestamp: Date.now() / 1000,
  metadata,
});
const emit = (...args: Parameters<typeof event>) =>
  act(async () => mocks.emit?.(event(...args)));

it("侧栏不跟着每段字重画，但回答开始和结束时会更新", async () => {
  render(
    <ChatStateAdapterProvider>
      <WorkspaceSidebar />
      <Page />
    </ChatStateAdapterProvider>,
  );
  await act(async () => fireEvent.click(screen.getByText("Send")));
  await emit("session", 0);
  await emit("content", 1, "a");
  await act(async () => new Promise((done) => setTimeout(done, 50)));
  expect([...(mocks.sidebar.at(-1)?.liveSessionIds ?? [])]).toEqual(["session-live"]);

  const before = mocks.sidebar.length;
  for (let seq = 2; seq < 12; seq += 1) await emit("content", seq, "b");
  expect(screen.getByTestId("answer")).toHaveTextContent("abbbbbbbbbb");
  expect(mocks.sidebar.length).toBe(before);

  await emit("done", 12, "", { status: "completed", user_message_id: 1, assistant_message_id: 2 });
  expect([...(mocks.sidebar.at(-1)?.liveSessionIds ?? [])]).toEqual([]);
});

describe("SessionAvatar", () => {
  it("没跑过的对话不挂画布；跑过之后留着它，好让它淡出", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const view = render(<SessionAvatar sessionId="s" workspaceId="" mark="idle" />);
    expect(view.container.querySelector("canvas")).toBeNull();
    view.rerender(<SessionAvatar sessionId="s" workspaceId="" mark="running" />);
    expect(view.container.querySelector("canvas")).not.toBeNull();
    view.rerender(<SessionAvatar sessionId="s" workspaceId="" mark="idle" />);
    expect(view.container.querySelector("canvas")).not.toBeNull();
  });
});

describe("TurnNavigator 在窄屏上", () => {
  const entries = ["a", "b", "c"].map((key) => ({ key, title: key })) as unknown as ChatOutlineEntry[];

  it("刻度条藏着时不跟着滚动找位置，Alt+上下键仍然从正在看的那一问跳", () => {
    // 每一问高 400；窗口左边没有空白，刻度条放不下。
    const root = { current: null as HTMLDivElement | null };
    const onJump = vi.fn();
    render(
      <div>
        <div ref={root}>
          <div data-chat-column>
            {entries.map(({ key }) => (
              <div key={key} data-turn-key={key} />
            ))}
          </div>
        </div>
        <TurnNavigator entries={entries} scrollRootRef={root} onJump={onJump} onJumpToBottom={vi.fn()} />
      </div>,
    );
    let scrolled = 0;
    const rects = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        const at = ["a", "b", "c"].indexOf(this.dataset.turnKey ?? "");
        return { left: 0, top: at < 0 ? 0 : at * 400 - scrolled } as DOMRect;
      });
    scrolled = 420;
    fireEvent.scroll(root.current!);
    expect(rects).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "ArrowDown", altKey: true });
    expect(onJump).toHaveBeenLastCalledWith("c");
    fireEvent.keyDown(window, { key: "ArrowUp", altKey: true });
    expect(onJump).toHaveBeenLastCalledWith("a");
  });
});
