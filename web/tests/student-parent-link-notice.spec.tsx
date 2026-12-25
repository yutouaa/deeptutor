import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ParentLinkNotice } from "@/features/student-shell/ParentLinkNotice";

// 学生账号页上的知情提示：管理员开了家长链接才出现，读不到就什么也不显示。

const mocks = vi.hoisted(() => ({ active: vi.fn() }));

vi.mock("@/lib/profile-api", () => ({ getOwnParentLinkActive: mocks.active }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

beforeEach(() => {
  mocks.active.mockReset();
});
afterEach(cleanup);

describe("the parent link notice on a student's account page", () => {
  it("tells the student what a parent can and cannot see when a link is on", async () => {
    mocks.active.mockResolvedValue(true);
    render(<ParentLinkNotice />);
    const notice = await screen.findByTestId("parent-link-notice");
    expect(notice.textContent).toContain("how many practice questions you got right on the first try");
    expect(notice.textContent).toContain("how often you opened a full solution");
    expect(notice.textContent).toContain("They cannot see your chats or photos.");
  });

  it("shows nothing when there is no link", async () => {
    mocks.active.mockResolvedValue(false);
    const { container } = render(<ParentLinkNotice />);
    await waitFor(() => expect(mocks.active).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it.each([
    ["on", async () => true],
    ["off", async () => false],
    ["unknown", async () => Promise.reject(new Error("boom"))],
  ])("tells the account page once the answer is in (%s)", async (_name, answer) => {
    mocks.active.mockImplementation(answer);
    const onSettled = vi.fn();
    render(<ParentLinkNotice onSettled={onSettled} />);
    expect(onSettled).not.toHaveBeenCalled();
    await waitFor(() => expect(onSettled).toHaveBeenCalledTimes(1));
  });

  it("shows nothing when the status cannot be read, instead of frightening the student", async () => {
    mocks.active.mockRejectedValue(new Error("boom"));
    const { container } = render(<ParentLinkNotice />);
    await waitFor(() => expect(mocks.active).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});
