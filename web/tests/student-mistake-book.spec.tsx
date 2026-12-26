import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MistakeBook } from "@/features/student-shell/mistakes/MistakeBook";

// 学生的错题本页：两栏、挪动、删除要确认、「再练一道」只往输入框放话。

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  push: vi.fn(),
  prefetch: vi.fn(),
  setPendingPrompt: vi.fn(),
  loadRenderer: vi.fn(),
  loadMath: vi.fn(),
}));

vi.mock("@/lib/notebook-api", () => ({
  listNotebookEntries: mocks.list,
  updateNotebookEntry: mocks.update,
  deleteNotebookEntry: mocks.remove,
}));
vi.mock("@/lib/pending-prompt", () => ({ setPendingPrompt: mocks.setPendingPrompt }));
vi.mock("next/navigation", () => {
  const router = { push: mocks.push, prefetch: mocks.prefetch };
  return { useRouter: () => router };
});
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useLinkStatus: () => ({ pending: false }),
}));
const drawn = vi.hoisted(() => ({ count: 0 }));
vi.mock("@/components/common/MarkdownRenderer", () => ({
  default: ({ content }: { content: string }) => {
    drawn.count += 1;
    return <div>{content}</div>;
  },
}));
// 排公式要的两个文件：真的很大，这里换成「下好了」，下不来的情形单独测。
vi.mock("@/components/common/rich-markdown-loader", () => ({
  preloadRichMarkdownRenderer: mocks.loadRenderer,
}));
vi.mock("@/components/common/markdown-math-loader", () => ({
  preloadMarkdownMath: mocks.loadMath,
}));
vi.mock("react-i18next", () => {
  // 和真的一样：语言没换，每次拿到的是同一个 t。
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});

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
  mocks.loadRenderer.mockResolvedValue(undefined);
  mocks.loadMath.mockResolvedValue(undefined);
});
afterEach(cleanup);
// 卡片淡出、下面的滑上来一共不到 0.4 秒，走的是真的计时器。等它走完再收场，不然页面环境已经拆了，
// 它才回来改状态，整批测试会以「window is not defined」收尾（在 CI 上出现过）。
afterAll(() => new Promise((resolve) => setTimeout(resolve, 450)));

describe("MistakeBook", () => {
  it("lists the wrong answers to review and counts both columns", async () => {
    listing([entry(1), entry(2)], [entry(3, { resolved: true })]);
    render(<MistakeBook />);

    expect(await screen.findAllByTestId("mistake-card")).toHaveLength(2);
    expect(screen.getByRole("tab", { name: /To review 2/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Mastered questions 1/ })).toBeTruthy();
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
    expect(screen.getByRole("tab", { name: /Mastered questions 1/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Mastered questions/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Move back to review/ }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(1, { resolved: false }));
    await waitFor(() => expect(screen.getByRole("tab", { name: /To review 1/ })).toBeTruthy());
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

  it("says a change failed on the card it was about, not at the top of the page", async () => {
    listing([entry(1), entry(2)], []);
    mocks.update.mockRejectedValue(new Error("boom"));
    render(<MistakeBook />);
    const cards = await screen.findAllByTestId("mistake-card");

    fireEvent.click(within(cards[1]!).getByRole("button", { name: /Mark as mastered/ }));
    expect(await within(cards[1]!).findByRole("alert")).toBeTruthy();
    expect(within(cards[0]!).queryByRole("alert")).toBeNull();
    // 能马上再试；这次成了，那句话跟着卡片一起走。
    mocks.update.mockResolvedValue(undefined);
    fireEvent.click(within(cards[1]!).getByRole("button", { name: /Mark as mastered/ }));
    await waitFor(() => expect(screen.getAllByTestId("mistake-card")).toHaveLength(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps each question's own state when two are touched in a row", async () => {
    listing([entry(1), entry(2)], []);
    const answers: Array<{ ok: () => void; no: () => void }> = [];
    mocks.update.mockImplementation(
      () => new Promise<void>((ok, no) => answers.push({ ok: () => ok(), no: () => no(new Error("x")) })),
    );
    render(<MistakeBook />);
    const [first, second] = await screen.findAllByTestId("mistake-card");
    const mark = (card: HTMLElement) => within(card).getByRole("button", { name: "Mark as mastered" });

    fireEvent.click(mark(first));
    fireEvent.click(mark(second));
    // The first one is still waiting for its answer, so it cannot be sent again.
    expect(mark(first)).toBeDisabled();
    expect(mocks.update).toHaveBeenCalledTimes(2);

    await act(async () => answers.forEach((answer) => answer.no()));
    for (const card of [first, second]) {
      expect(within(card).getByRole("alert")).toHaveTextContent("That did not go through");
      expect(mark(card)).toBeEnabled();
    }
  });

  it("asks before deleting, and only then deletes", async () => {
    listing([entry(1), entry(2)], []);
    render(<MistakeBook />);
    const cards = await screen.findAllByTestId("mistake-card");

    fireEvent.click(within(cards[0]!).getByRole("button", { name: "Delete" }));
    expect(mocks.remove).not.toHaveBeenCalled();
    const ask = () => within(screen.getByRole("alertdialog", { name: "Delete this question?" }));
    fireEvent.click(ask().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(mocks.remove).not.toHaveBeenCalled();

    fireEvent.click(within(cards[0]!).getByRole("button", { name: "Delete" }));
    fireEvent.click(ask().getByRole("button", { name: "Yes, delete" }));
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

describe("MistakeBook while things are on their way", () => {
  /** 让承诺链跑完，并把假计时器推进 `ms` 毫秒。 */
  async function flush(ms = 0) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }
  const cards = () => screen.queryAllByTestId("mistake-card");
  const list = () => cards()[0]!.closest("ul")!;

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(Element.prototype, "animate");
  });

  it("waits for the formula renderer, so no raw TeX shows first", async () => {
    let ready = () => undefined as void;
    mocks.loadMath.mockReturnValue(new Promise<void>((resolve) => (ready = resolve)));
    listing([entry(1)], []);
    render(<MistakeBook />);
    await flush(300);
    expect(cards()).toHaveLength(0);
    expect(screen.getByRole("status", { name: "Loading…" })).toBeTruthy();
    // 数量还不知道：位置留着，但不念出来。
    expect(screen.getByRole("tab", { name: "To review" })).toBeTruthy();

    ready();
    await flush();
    expect(cards()).toHaveLength(1);
  });

  it.each([
    ["never arrives", () => new Promise<void>(() => undefined), 1_500],
    ["cannot be loaded", () => Promise.reject(new Error("chunk")), 0],
  ])("still shows the questions when the renderer %s", async (_name, load, ms) => {
    mocks.loadRenderer.mockImplementation(load);
    listing([entry(1)], []);
    render(<MistakeBook />);
    await flush(ms);
    expect(cards()).toHaveLength(1);
  });

  it("fades the card out, then slides the ones below up, and takes no taps meanwhile", async () => {
    const animate = vi.fn();
    Object.defineProperty(Element.prototype, "animate", { configurable: true, value: animate });
    // jsdom 不排版：按卡片在列表里的次序给一个位置，每张 100 高。
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const index = this.parentElement ? [...this.parentElement.children].indexOf(this) : 0;
      return { top: index * 100, height: 100 } as DOMRect;
    });
    listing([entry(1), entry(2), entry(3)], []);
    render(<MistakeBook />);
    await flush();

    fireEvent.click(within(cards()[0]!).getByRole("button", { name: /Mark as mastered/ }));
    await flush();
    expect(cards()).toHaveLength(3);
    expect(list()).toHaveClass("pointer-events-none");
    expect(within(cards()[0]!).getByRole("button", { name: /Mark as mastered/ })).toBeDisabled();

    await flush(180);
    expect(cards()).toHaveLength(2);
    expect(animate).toHaveBeenCalledTimes(2);
    expect(animate.mock.calls[0]![0]).toEqual([
      { transform: "translateY(100px)" },
      { transform: "none" },
    ]);
    expect(list()).toHaveClass("pointer-events-none");

    await flush(200);
    expect(list()).not.toHaveClass("pointer-events-none");
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  it("neither fades nor slides when the system asks for less motion", async () => {
    const animate = vi.fn();
    Object.defineProperty(Element.prototype, "animate", { configurable: true, value: animate });
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) => ({ matches: query.includes("reduce") }) as MediaQueryList,
    );
    listing([entry(1), entry(2)], []);
    render(<MistakeBook />);
    await flush();
    fireEvent.click(within(cards()[0]!).getByRole("button", { name: /Mark as mastered/ }));
    await flush();
    expect(cards()).toHaveLength(1);
    expect(animate).not.toHaveBeenCalled();
    await flush(200);
  });

  it("does not draw every question again when one of them is touched", async () => {
    let answer = () => undefined as void;
    mocks.update.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
    listing([entry(1), entry(2), entry(3)], []);
    render(<MistakeBook />);
    await flush();
    drawn.count = 0;
    fireEvent.click(within(cards()[0]!).getByRole("button", { name: /Mark as mastered/ }));
    await flush();
    // 只有被点的那张（每张一段题目）。
    expect(drawn.count).toBe(1);
    answer();
    await flush(400);
    expect(cards()).toHaveLength(2);
  });
});
