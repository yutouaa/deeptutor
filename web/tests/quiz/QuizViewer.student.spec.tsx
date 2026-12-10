import { StrictMode } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { initI18n } from "@/i18n/init";
import QuizViewer from "@/components/quiz/QuizViewer";
import { rememberShellProfile, resetShellProfileForTests } from "@/lib/shell-profile";
import type { QuizQuestion } from "@/lib/quiz-types";

initI18n("en");

// 学生没有错题本页面和分类，服务端也拒绝除作答读写以外的错题本接口。出题卡片因此不再
// 请求分类列表、不画收藏星标和归类菜单；作答的读取、提交和追问仍然走错题本的三个接口。

const mocks = vi.hoisted(() => ({
  lookupNotebookEntry: vi.fn(),
  updateNotebookEntry: vi.fn(),
  upsertNotebookEntry: vi.fn(),
  listCategories: vi.fn(),
  addEntryToCategory: vi.fn(),
  createCategory: vi.fn(),
  recordQuizResults: vi.fn(),
}));

vi.mock("@/lib/notebook-api", () => ({
  lookupNotebookEntry: mocks.lookupNotebookEntry,
  updateNotebookEntry: mocks.updateNotebookEntry,
  upsertNotebookEntry: mocks.upsertNotebookEntry,
  listCategories: mocks.listCategories,
  addEntryToCategory: mocks.addEntryToCategory,
  createCategory: mocks.createCategory,
}));
vi.mock("@/lib/session-api", () => ({ recordQuizResults: mocks.recordQuizResults }));
vi.mock("@/lib/quiz-judge", () => ({
  startQuizJudge: vi.fn(),
  readFileAsBase64: vi.fn(),
}));
vi.mock("@/context/QuizFollowupContext", () => ({
  useQuizFollowupController: () => ({ openFollowupTab: vi.fn() }),
  useAllFollowupThreads: () => ({}),
}));
vi.mock("@/components/common/MarkdownRenderer", () => ({
  default: ({ content }: { content: string }) => <>{content}</>,
}));

const question: QuizQuestion = {
  question_id: "q_1",
  question: "What is the capital of France?",
  question_type: "choice",
  options: { A: "Berlin", B: "Paris", C: "Madrid" },
  correct_answer: "B",
  explanation: "Paris is the capital of France.",
  difficulty: "easy",
};

async function answerTheQuestion() {
  const user = userEvent.setup();
  render(
    <StrictMode>
      <QuizViewer questions={[question]} sessionId="s1" turnId="t1" language="en" />
    </StrictMode>,
  );
  await user.click(screen.getByRole("button", { name: /Paris/ }));
  await user.click(screen.getByRole("button", { name: /Check Answer/ }));
}

beforeEach(() => {
  window.localStorage.clear();
  resetShellProfileForTests();
  mocks.lookupNotebookEntry.mockResolvedValue(null);
  mocks.updateNotebookEntry.mockResolvedValue({});
  mocks.upsertNotebookEntry.mockResolvedValue({ id: 11, bookmarked: false, user_answer_images: [] });
  mocks.listCategories.mockResolvedValue([]);
  mocks.recordQuizResults.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
  resetShellProfileForTests();
});

describe("QuizViewer in the student shell", () => {
  it("keeps the question bank controls for an ordinary account", async () => {
    await answerTheQuestion();

    expect(mocks.listCategories).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Mark question" })).toBeInTheDocument();
  });

  it("asks for no categories and draws no bookmark or filing menu", async () => {
    rememberShellProfile({ authenticated: true, role: "user", preset: "student" });
    await answerTheQuestion();

    expect(screen.getByText("Correct")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark question" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Unmark question" })).toBeNull();
    expect(mocks.listCategories).not.toHaveBeenCalled();
    // 追问按钮留着：它属于聊天，不属于错题本。
    expect(screen.getByRole("button", { name: /Follow-up/ })).toBeInTheDocument();
  });

  it("still reads and writes the student's own answer", async () => {
    rememberShellProfile({ authenticated: true, role: "user", preset: "student" });
    await answerTheQuestion();

    expect(mocks.lookupNotebookEntry).toHaveBeenCalledWith("s1", "q_1", "t1");
    await waitFor(() => expect(mocks.upsertNotebookEntry).toHaveBeenCalledTimes(1));
    expect(mocks.upsertNotebookEntry.mock.calls[0]?.[0]).toMatchObject({
      session_id: "s1",
      turn_id: "t1",
      question_id: "q_1",
    });
    await waitFor(() => expect(mocks.recordQuizResults).toHaveBeenCalled());
  });
});
