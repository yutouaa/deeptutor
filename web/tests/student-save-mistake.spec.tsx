import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SaveMistakeButton } from "@/features/student-shell/mistakes/SaveMistakeButton";

// 回答下面的小书签：只在回答存盘后出现，点一下写一条记录，再点是更新。

const mocks = vi.hoisted(() => ({ upsert: vi.fn() }));

vi.mock("@/lib/notebook-api", () => ({ upsertNotebookEntry: mocks.upsert }));
vi.mock("@/features/chat/messages/RoughActionButton", () => ({
  RoughActionButton: ({
    label,
    onClick,
    disabled,
  }: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" aria-label={label} onClick={onClick} disabled={disabled}>
      {label}
    </button>
  ),
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const question = { id: 1, role: "user", content: "2(x+3)=14 怎么解" };
const answer = { id: 2, role: "assistant", content: "先把括号展开。" };

beforeEach(() => {
  mocks.upsert.mockReset();
  mocks.upsert.mockResolvedValue({});
});
afterEach(cleanup);

describe("SaveMistakeButton", () => {
  it("writes one wrong-answer record with the question and the explanation", async () => {
    render(<SaveMistakeButton sessionId="s1" messages={[question, answer]} answer={answer} />);
    fireEvent.click(screen.getByRole("button", { name: "Save to your mistake book" }));

    await waitFor(() => expect(mocks.upsert).toHaveBeenCalledTimes(1));
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        session_id: "s1",
        origin_type: "conversation",
        question_id: "chat-2",
        question: "2(x+3)=14 怎么解",
        explanation: "先把括号展开。",
        question_type: "chat_saved",
        is_correct: false,
        result: "incorrect",
      }),
    );
    expect(await screen.findByRole("button", { name: "Saved to your mistake book" })).toBeTruthy();
  });

  it("says so when it could not save, and lets the student try again", async () => {
    mocks.upsert.mockRejectedValueOnce(new Error("down"));
    render(<SaveMistakeButton sessionId="s1" messages={[question, answer]} answer={answer} />);
    fireEvent.click(screen.getByRole("button", { name: "Save to your mistake book" }));
    const failed = await screen.findByRole("button", { name: "Could not save. Please try again." });
    fireEvent.click(failed);
    expect(await screen.findByRole("button", { name: "Saved to your mistake book" })).toBeTruthy();
    expect(mocks.upsert).toHaveBeenCalledTimes(2);
  });

  it("shows nothing for an answer that is not stored yet", () => {
    const live = { role: "assistant", content: "还在写……" };
    const { container } = render(
      <SaveMistakeButton sessionId="s1" messages={[question, live]} answer={live} />,
    );
    expect(container.textContent).toBe("");
  });
});
