import { act, render } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { AnswerRow } from "@/features/chat/messages/AnswerRow";
import { ChatMessageList } from "@/features/chat/messages";
import { initI18n } from "@/i18n/init";

initI18n("en");

// 回答每来一段字，消息列表都重跑一遍。这里钉住：前面写完的回答不跟着重画，对话再长也不会越来越卡。
const draws = vi.hoisted(() => ({ answers: [] as string[], buttons: [] as string[] }));
vi.mock("@/components/common/AssistantResponse", () => ({
  default: ({ content }: { content: string }) => {
    draws.answers.push(content);
    return <p>{content}</p>;
  },
}));

type Message = Parameters<typeof ChatMessageList>[0]["messages"][number];

const finished: Message[] = Array.from({ length: 3 }, (_, turn) => [
  { id: turn * 2 + 1, role: "user" as const, content: `question ${turn}`, parentMessageId: turn * 2 || null },
  { id: turn * 2 + 2, role: "assistant" as const, content: `answer ${turn}`, parentMessageId: turn * 2 + 1 },
]).flat();
const streaming = (text: string): Message[] => [
  ...finished,
  { id: 7, role: "user", content: "next", parentMessageId: 6 },
  { id: 8, role: "assistant", content: text, parentMessageId: 7 },
];

function Bookmark({ of }: { of: string }) {
  draws.buttons.push(of);
  return null;
}
const stable = {
  isStreaming: true,
  language: "en",
  onCopyAssistantMessage: vi.fn(),
  onRegenerateMessage: vi.fn(),
  onDeleteTurn: vi.fn(),
  onLoadMessageTrace: vi.fn(),
  onReleaseMessageTrace: vi.fn(),
};
// 聊天页给的这个函数依赖整段消息，每来一段字就是新的；它做出来的东西一样就不该重画。
const actions = () =>
  function BookmarkFor(message: Message) {
    return <Bookmark of={message.content} />;
  };

beforeEach(() => {
  draws.answers.length = 0;
  draws.buttons.length = 0;
});

it("后面在出字时，写完的回答和它下面的按钮都不重画", async () => {
  const view = render(
    <ChatMessageList {...stable} messages={streaming("a")} assistantActions={actions()} />,
  );
  await act(async () => undefined);
  expect(draws.buttons).toEqual(expect.arrayContaining(["answer 0", "answer 1", "answer 2"]));
  draws.answers.length = 0;
  draws.buttons.length = 0;

  for (const text of ["ab", "abc", "abcd"]) {
    await act(async () =>
      view.rerender(
        <ChatMessageList {...stable} messages={streaming(text)} assistantActions={actions()} />,
      ),
    );
  }
  expect(view.container).toHaveTextContent("abcd");
  expect(draws.answers.filter((content) => content.startsWith("answer"))).toEqual([]);
  expect(draws.buttons.filter((content) => content.startsWith("answer"))).toEqual([]);
});

it("写完的回答自己变了，照样重画", () => {
  const row = (label: string, onClick: () => void) => (
    <AnswerRow track={undefined} lateHeight={undefined}>
      {[<b key="label">{label}</b>, null]}
      <button onClick={onClick}>go</button>
    </AnswerRow>
  );
  const first = vi.fn();
  const second = vi.fn();
  const view = render(row("old", first));
  view.rerender(row("new", first));
  expect(view.getByText("new")).toBeInTheDocument();
  // 函数只认同一个引用：换了就用新的，不会点到旧的。
  view.rerender(row("new", second));
  view.getByText("go").click();
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});
