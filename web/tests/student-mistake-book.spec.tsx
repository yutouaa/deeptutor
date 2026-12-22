import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MistakeBook } from "@/features/student-shell/mistakes/MistakeBook";

// 学生的错题本页：两栏、挪动、删除要确认、「再练一道」只往输入框放话。

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  push: vi.fn(),
  setPendingPrompt: vi.fn(),
}));

vi.mock("@/lib/notebook-api", () => ({
  listNotebookEntries: mocks.list,
  updateNotebookEntry: mocks.update,
  deleteNotebookEntry: mocks.remove,
}));
vi.mock("@/lib/pending-prompt", () => ({ setPendingPrompt: mocks.setPendingPrompt }));
vi.mock("next/navigation", () => {
  const router = { push: mocks.push };
  return { useRouter: () => router };
});
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/common/MarkdownRenderer", () => ({
  default: ({ content }: { content: string }) => <div>{content}</div>,
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

function entry(id: number, patch: Record<string, unknown> = {}) {
  return {
    id,
    session_id: "s1",
    session_title: "",
    origin_type: "conversation",
    origin_ref: "s1",
    turn_id: "",
    question_id: `q${id}`,
    question: `第 ${id} 题`,
    question_type: "choice",
    options: {},
    correct_answer: "",
    explanation: "",
    difficulty: "",
    user_answer: "",
    source: "deep_question",
    is_correct: false,
    resolved: false,
    bookmarked: false,
    created_at: 1,
    updated_at: 1,
    ...patch,
  };
}

function listing(open: unknown[], done: unknown[]) {
  mocks.list.mockImplementation(async (filter: { resolved?: boolean }) => {
    const items = filter.resolved ? done : open;
    return { items, total: items.length };
  });
}

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.update.mockResolvedValue(undefined);
  mocks.remove.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe("MistakeBook", () => {
  it("lists the wrong answers to review and counts both columns", async () => {
    listing([entry(1), entry(2)], [entry(3, { resolved: true })]);
    render(<MistakeBook />);

    expect(await screen.findAllByTestId("mistake-card")).toHaveLength(2);
    expect(screen.getByRole("tab", { name: /To review · 2/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Mastered questions · 1/ })).toBeTruthy();
    // 只问答错的、没有分类和练习队列这些别的筛选。
    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({ is_correct: false, resolved: false }),
    );
    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({ is_correct: false, resolved: true }),
    );
    fireEvent.click(screen.getByRole("tab", { name: /Mastered questions/ }));
    expect(screen.getAllByTestId("mistake-card")).toHaveLength(1);
    expect(screen.getByText("第 3 题")).toBeTruthy();
  });

  it("shows a saved explanation without the markers the chat turns into answer boxes", async () => {
    listing([entry(1, { question_type: "chat_saved", explanation: "先试第一步：\n\n[[answer:q1]]" })], []);
    render(<MistakeBook />);
    const card = await screen.findByTestId("mistake-card");
    expect(card).toHaveTextContent("先试第一步：");
    expect(card).not.toHaveTextContent("[[answer");
  });

  it("moves a question to the mastered column and back", async () => {
    listing([entry(1)], []);
    render(<MistakeBook />);
    await screen.findByTestId("mistake-card");

    fireEvent.click(screen.getByRole("button", { name: /Mark as mastered/ }));
    await waitFor(() => expect(screen.getByTestId("mistakes-empty")).toBeTruthy());
    expect(mocks.update).toHaveBeenCalledWith(1, { resolved: true });
    expect(screen.getByRole("tab", { name: /Mastered questions · 1/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Mastered questions/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Move back to review/ }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(1, { resolved: false }));
    await waitFor(() => expect(screen.getByRole("tab", { name: /To review · 1/ })).toBeTruthy());
  });

  it("keeps the question and says so when the change does not go through", async () => {
    listing([entry(1)], []);
    mocks.update.mockRejectedValue(new Error("boom"));
    render(<MistakeBook />);
    await screen.findByTestId("mistake-card");

    fireEvent.click(screen.getByRole("button", { name: /Mark as mastered/ }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getAllByTestId("mistake-card")).toHaveLength(1);
  });

  it("asks before deleting, and only then deletes", async () => {
    listing([entry(1), entry(2)], []);
    render(<MistakeBook />);
    const cards = await screen.findAllByTestId("mistake-card");

    fireEvent.click(within(cards[0]!).getByRole("button", { name: "Delete" }));
    expect(mocks.remove).not.toHaveBeenCalled();
    fireEvent.click(within(cards[0]!).getByRole("button", { name: "Keep it" }));
    expect(mocks.remove).not.toHaveBeenCalled();

    fireEvent.click(within(cards[0]!).getByRole("button", { name: "Delete" }));
    fireEvent.click(within(cards[0]!).getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith(1));
    await waitFor(() => expect(screen.getAllByTestId("mistake-card")).toHaveLength(1));
    expect(screen.getByText("第 2 题")).toBeTruthy();
  });

  it("practice again puts a sentence in the next chat's box and opens the chat", async () => {
    listing([entry(1, { question: "3+5=?" })], []);
    render(<MistakeBook />);
    await screen.findByTestId("mistake-card");

    fireEvent.click(screen.getByRole("button", { name: /Practice a similar one/ }));
    expect(mocks.setPendingPrompt).toHaveBeenCalledTimes(1);
    expect(String(mocks.setPendingPrompt.mock.calls[0]![0])).toContain("3+5=?");
    expect(mocks.push).toHaveBeenCalledWith("/chat");
    // 只是预填：没有任何发问的请求。
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("links back to the chat the question came from, and labels saved answers", async () => {
    listing(
      [entry(1, { question_type: "chat_saved", session_id: "abc 1", explanation: "先看符号" })],
      [],
    );
    render(<MistakeBook />);
    await screen.findByTestId("mistake-card");
    expect(screen.getByText("Saved from a chat")).toBeTruthy();
    expect(screen.getByText("The explanation you saved")).toBeTruthy();
    const back = screen.getByRole("link", { name: /Back to that chat/ });
    expect(back.getAttribute("href")).toBe("/chat/abc%201");
  });

  it("says so when the list cannot be loaded, and loads again on retry", async () => {
    mocks.list.mockRejectedValue(new Error("down"));
    render(<MistakeBook />);
    expect(await screen.findByText("Could not load your mistake book.")).toBeTruthy();

    mocks.list.mockReset();
    listing([entry(1)], []);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findAllByTestId("mistake-card")).toHaveLength(1);
  });

  it("shows an empty-state sentence per column", async () => {
    listing([], []);
    render(<MistakeBook />);
    expect(await screen.findByTestId("mistakes-empty")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Mastered questions/ }));
    expect(screen.getByText("Nothing marked as mastered yet.")).toBeTruthy();
  });
});
