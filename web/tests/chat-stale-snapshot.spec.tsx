import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { ChatStateAdapterProvider, useChatStateAdapter } from "@/features/chat/ChatStateAdapter";
import { initI18n } from "@/i18n/init";

initI18n("en");

// 打开对话时读回来的那一份，可能读得早、到得晚：回答已经写完，它还写着「正在回答」。
const sockets = vi.hoisted(
  () => [] as Array<{ emit: (event: Record<string, unknown>) => void; sent: Array<Record<string, unknown>> }>,
);
vi.mock("@/features/chat/transport/UnifiedTurnClient", () => ({
  UnifiedTurnClient: class {
    connected = true;
    sent: Array<Record<string, unknown>> = [];
    constructor(emit: (event: Record<string, unknown>) => void) {
      sockets.push({ emit, sent: this.sent });
    }
    connect() {}
    disconnect() {}
    send(message: Record<string, unknown>) {
      this.sent.push(message);
    }
    setResumeState() {}
  },
}));

function Page() {
  const { state, sendMessage, showCachedSession, loadSession } = useChatStateAdapter();
  return (
    <>
      <button onClick={() => sendMessage("Hello")}>Send</button>
      <button onClick={() => void loadSession("s1", { revalidate: showCachedSession("s1") })}>Open</button>
      <button onClick={() => void loadSession("s1")}>Read again</button>
      <p data-testid="state">{state.isStreaming ? "answering" : "ready"}</p>
      <ol>
        {state.messages.map((message) => (
          <li key={message.id}>{message.content}</li>
        ))}
      </ol>
    </>
  );
}

const question = { id: 1, role: "user", content: "Hello" };
const answer = { id: 2, role: "assistant", content: "x = 2", trace: { turn_id: "t1" } };
const running = { id: "t1", turn_id: "t1", status: "running", created_at: 100 };
const copy = (session: object) =>
  Response.json({
    session_id: "s1",
    title: "Equation",
    updated_at: Date.now() / 1000,
    messages: [question],
    active_turns: [],
    active_turn_id: "",
    preferences: {},
    ...session,
  });

let reply: (response: Response) => void;
const answerRead = (session: object) => act(async () => reply(copy(session)));
const click = (name: string) => act(async () => fireEvent.click(screen.getByText(name)));
const emit = (socket: number, type: string, seq: number, content = "", metadata: object = {}) =>
  act(async () =>
    sockets[socket].emit({
      type,
      source: "chat",
      stage: "responding",
      content,
      session_id: "s1",
      turn_id: "t1",
      seq,
      timestamp: Date.now() / 1000,
      metadata,
    }),
  );
const finish = (socket: number) =>
  emit(socket, "done", 2, "", { status: "completed", user_message_id: 1, assistant_message_id: 2 });
const shown = () => screen.getAllByRole("listitem").map((row) => row.textContent);

beforeEach(async () => {
  sockets.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn((url) =>
      String(url).includes("/api/sessions/s1")
        ? new Promise<Response>((resolve) => (reply = resolve))
        : Promise.resolve(new Response("{}", { status: 404 })),
    ),
  );
  await act(async () => {
    render(
      <ChatStateAdapterProvider>
        <Page />
      </ChatStateAdapterProvider>,
    );
  });
});

it.each([
  ["还在回答", { status: "running", active_turns: [running], active_turn_id: "t1" }],
  ["还在回答，却没有正在跑的回合", { status: "running" }],
  ["还没开始问", { status: "idle", messages: [] }],
])("回答写完之后才到的旧内容写着「%s」：不用它", async (_name, session) => {
  await click("Send");
  await emit(0, "session", 0);
  await click("Open");
  await emit(0, "content", 1, "x = 2");
  await finish(0);
  await answerRead(session);

  expect(screen.getByTestId("state")).toHaveTextContent("ready");
  expect(shown()).toEqual(["Hello", "x = 2"]);
  expect(sockets).toHaveLength(1);
});

it("回答写完之后才去读，服务端还没把这一轮记成结束：也不用它", async () => {
  await click("Send");
  await emit(0, "session", 0);
  await emit(0, "content", 1, "x = 2");
  await finish(0);
  await click("Open");
  await answerRead({ status: "running", active_turns: [running], active_turn_id: "t1" });

  expect(screen.getByTestId("state")).toHaveTextContent("ready");
  expect(shown()).toEqual(["Hello", "x = 2"]);
});

it("别处问的、又答完了的，照样用读回来的那一份", async () => {
  await click("Send");
  await emit(0, "session", 0);
  await emit(0, "content", 1, "x = 2");
  await finish(0);
  await click("Open");
  await answerRead({ status: "completed", messages: [question, answer, { id: 3, role: "user", content: "Why?" }] });

  expect(shown()).toEqual(["Hello", "x = 2", "Why?"]);
});

it("刷新时读到「正在回答」、正在跑的那一栏却空着：照样接上那一轮，等得到结尾", async () => {
  await click("Open");
  await answerRead({ status: "running", active_turn_id: "t1" });

  expect(screen.getByTestId("state")).toHaveTextContent("answering");
  expect(sockets[0]?.sent).toEqual([expect.objectContaining({ type: "subscribe_turn", turn_id: "t1" })]);
  await emit(0, "content", 1, "x = 2");
  await finish(0);
  expect(screen.getByTestId("state")).toHaveTextContent("ready");
  expect(shown()).toEqual(["Hello", "x = 2"]);
});

it.each([
  ["记到这一轮名下了", answer],
  ["还没记到这一轮名下", { ...answer, trace: { turn_id: null }, created_at: 105 }],
])("刷新时回答已经存下（%s）、回合还没收尾：同一个回答只出现一遍", async (_name, stored) => {
  const earlier = { id: 0, role: "assistant", content: "Hi", trace: { turn_id: null }, created_at: 90 };
  await click("Open");
  await answerRead({
    status: "running",
    active_turns: [running],
    active_turn_id: "t1",
    messages: [earlier, question, stored],
  });
  await emit(0, "content", 1, "x = 2");
  await finish(0);

  expect(shown()).toEqual(["Hi", "Hello", "x = 2"]);
});

it("答到一半重新读一遍：换一条新连接从头接，前半截不会丢", async () => {
  await click("Send");
  await emit(0, "session", 0);
  await emit(0, "content", 1, "x = ");
  await click("Read again");
  await answerRead({ status: "running", active_turns: [running], active_turn_id: "t1" });

  expect(sockets[1]?.sent).toEqual([
    expect.objectContaining({ type: "subscribe_turn", turn_id: "t1", after_seq: 0 }),
  ]);
  await emit(1, "content", 1, "x = ");
  await emit(0, "content", 2, "stray");
  await emit(1, "content", 2, "2");
  await emit(1, "done", 3, "", { status: "completed", user_message_id: 1, assistant_message_id: 2 });
  expect(screen.getByTestId("state")).toHaveTextContent("ready");
  expect(shown()).toEqual(["Hello", "x = 2"]);
});
