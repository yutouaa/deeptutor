import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { ChatStateAdapterProvider, useChatStateAdapter } from "@/features/chat/ChatStateAdapter";
import { initI18n } from "@/i18n/init";

initI18n("en");

// 第一个回答写完就接着问：标题这时才起好，从上一轮的连接送来，要认；上一轮别的消息不能算到新的一轮头上。
const turns = vi.hoisted(() => [] as Array<(event: Record<string, unknown>) => void>);
vi.mock("@/features/chat/transport/UnifiedTurnClient", () => ({
  UnifiedTurnClient: class {
    connected = true;
    constructor(emit: (event: Record<string, unknown>) => void) {
      turns.push(emit);
    }
    connect() {}
    disconnect() {}
    send() {}
    setResumeState() {}
  },
}));

function Page() {
  const { state, sendMessage } = useChatStateAdapter();
  return (
    <>
      <button onClick={() => sendMessage("Hello")}>Send</button>
      <h1>{state.sessionTitle}</h1>
      <p data-testid="path">{state.masteryPathId}</p>
      <p data-testid="answer">{state.messages.at(-1)?.content}</p>
    </>
  );
}

const emit = (turn: number, type: string, seq: number, content = "", metadata: object = {}) =>
  act(async () =>
    turns[turn]({
      type,
      source: "chat",
      stage: "responding",
      content,
      session_id: "s1",
      turn_id: `turn-${turn}`,
      seq,
      timestamp: Date.now() / 1000,
      metadata,
    }),
  );
const send = () => act(async () => fireEvent.click(screen.getByText("Send")));

beforeEach(() => {
  turns.length = 0;
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}", { status: 404 }))));
});

it("新的一轮已经在答了，上一轮送来的标题照样用上，别的不认", async () => {
  render(
    <ChatStateAdapterProvider>
      <Page />
    </ChatStateAdapterProvider>,
  );
  await send();
  await emit(0, "session", 0);
  await emit(0, "content", 1, "first");
  await emit(0, "done", 2, "", { status: "completed", user_message_id: 1, assistant_message_id: 2 });

  await send();
  expect(turns).toHaveLength(2);
  await emit(1, "session", 0);
  await emit(1, "content", 1, "second");

  await emit(0, "session_meta", 3, "", { mastery_path_id: "old-path" });
  expect(screen.getByTestId("path")).toBeEmptyDOMElement();
  await emit(0, "session_meta", 4, "", { title: "一元二次方程", session_id: "s1" });
  expect(screen.getByRole("heading")).toHaveTextContent("一元二次方程");
  await emit(0, "content", 5, "stray");
  expect(screen.getByTestId("answer")).toHaveTextContent(/^second$/);
});
