import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LearningNotesCard } from "@/features/student-shell/LearningNotesCard";

// 学生账号页上 AI 记下的学习情况：看得到、一条条删得掉、也能全部删掉，每次都先问一句。

const mocks = vi.hoisted(() => ({ read: vi.fn(), forget: vi.fn() }));

vi.mock("@/lib/profile-api", () => ({
  getOwnLearningNotes: mocks.read,
  forgetLearningNotes: mocks.forget,
}));
const { value } = vi.hoisted(() => ({
  value: {
    t: (key: string, vars?: Record<string, string>) =>
      key.replace(/\{\{(\w+)\}\}/g, (_all, name: string) => vars?.[name] ?? ""),
  },
}));
vi.mock("react-i18next", () => ({ useTranslation: () => value }));

const SIGN = { id: 1, kind: "weak_point", subject: "数学", text: "移项忘了变号", status: "weak" };
const MOTION = {
  id: 2,
  kind: "question_type",
  subject: "物理",
  text: "多过程求加速度",
  status: "improving",
};

const card = () => screen.findByTestId("learning-notes");
const answer = (name: string) =>
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name }));

beforeEach(() => {
  mocks.read.mockReset().mockResolvedValue({ enabled: true, notes: [SIGN, MOTION] });
  mocks.forget.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

describe("what the AI remembers, on a student's account page", () => {
  it("lists the notes, weak points first, and says what each one is", async () => {
    mocks.read.mockResolvedValue({ enabled: true, notes: [MOTION, SIGN] });
    render(<LearningNotesCard />);
    const text = (await card()).textContent ?? "";
    expect(text.indexOf(SIGN.text)).toBeLessThan(text.indexOf(MOTION.text));
    expect(text).toContain("数学 · Where you get stuck");
    expect(text).toContain("物理 · Question types you often miss · Getting better");
    expect(text).toContain("Parents cannot see this.");
  });

  it("says so when it is switched off and only old notes are left", async () => {
    mocks.read.mockResolvedValue({ enabled: false, notes: [SIGN] });
    render(<LearningNotesCard />);
    const text = (await card()).textContent ?? "";
    expect(text).toContain("This is switched off");
    expect(text).not.toContain("pays extra attention there next time");
    expect(text).toContain(SIGN.text);
  });

  it("forgets one note after asking, and keeps the rest", async () => {
    render(<LearningNotesCard />);
    await card();
    fireEvent.click(screen.getByRole("button", { name: `Forget: ${SIGN.text}` }));
    expect(mocks.forget).not.toHaveBeenCalled();
    answer("Forget");
    await waitFor(() => expect(screen.queryByText(SIGN.text)).toBeNull());
    expect(mocks.forget).toHaveBeenCalledWith(SIGN.id);
    expect(screen.getByText(MOTION.text)).toBeTruthy();
  });

  it("does nothing when the student changes their mind", async () => {
    render(<LearningNotesCard />);
    await card();
    fireEvent.click(screen.getByRole("button", { name: "Forget everything" }));
    answer("Cancel");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(mocks.forget).not.toHaveBeenCalled();
    expect(screen.getByText(SIGN.text)).toBeTruthy();
  });

  it("forgets everything and then says there is nothing", async () => {
    render(<LearningNotesCard />);
    await card();
    fireEvent.click(screen.getByRole("button", { name: "Forget everything" }));
    answer("Forget everything");
    await screen.findByText(/Nothing noted yet/);
    expect(mocks.forget).toHaveBeenCalledWith(undefined);
  });

  it("keeps a note that could not be deleted and says so", async () => {
    mocks.forget.mockRejectedValue(new Error("down"));
    render(<LearningNotesCard />);
    await card();
    fireEvent.click(screen.getByRole("button", { name: `Forget: ${SIGN.text}` }));
    answer("Forget");
    expect((await screen.findByRole("alert")).textContent).toBe("Could not save. Please try again.");
    expect(screen.getByText(SIGN.text)).toBeTruthy();
  });

  it.each([
    ["the memory is off and nothing was noted", async () => ({ enabled: false, notes: [] })],
    ["it cannot be read", async () => Promise.reject(new Error("down"))],
  ])("stays away when %s, and still lets the page go on", async (_name, read) => {
    mocks.read.mockImplementation(read);
    const onSettled = vi.fn();
    const { container } = render(<LearningNotesCard onSettled={onSettled} />);
    await waitFor(() => expect(onSettled).toHaveBeenCalledTimes(1));
    expect(container.textContent).toBe("");
  });

  it("still shows old notes for deletion when the memory is off", async () => {
    mocks.read.mockResolvedValue({ enabled: false, notes: [SIGN] });
    render(<LearningNotesCard />);
    expect((await card()).textContent).toContain(SIGN.text);
  });
});
