import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountPanel } from "@/features/student-shell/AccountPanel";

// 学生在自己的账号页选年级：一改就存，存不上就放回去并说一声。

const mocks = vi.hoisted(() => ({
  getProfile: vi.fn(),
  setOwnGrade: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("@/lib/profile-api", () => ({
  getProfile: mocks.getProfile,
  setOwnGrade: mocks.setOwnGrade,
  changeOwnPassword: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ logout: vi.fn() }));
vi.mock("@/hooks/useAuthStatus", () => ({ useAuthStatus: () => ({ userId: "u1" }) }));
vi.mock("@/components/UserAvatar", () => ({ UserAvatar: () => null }));
vi.mock("@/features/student-shell/HomeScreenCard", () => ({ HomeScreenCard: () => null }));
vi.mock("@/features/student-shell/LearningNotesCard", () => ({ LearningNotesCard: () => null }));
vi.mock("@/features/student-shell/ParentLinkNotice", () => ({ ParentLinkNotice: () => null }));

// 路由和参数对象每次渲染都是同一个：账号页的 effect 依赖它们，新对象会让页面一直重新加载。
vi.mock("next/navigation", () => {
  const router = { replace: mocks.replace };
  const params = new URLSearchParams();
  return { useRouter: () => router, useSearchParams: () => params };
});

const fill = (key: string) => key;
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: fill }) }));

const PROFILE = {
  id: "u1",
  username: "xiaoming",
  role: "user" as const,
  created_at: "2026-12-01T00:00:00Z",
  must_change_password: false,
  can_change_password: true,
  grade: 8,
};

async function mount() {
  await act(async () => {
    render(<AccountPanel />);
  });
  await waitFor(() => expect((screen.getByLabelText("Grade") as HTMLSelectElement).disabled).toBe(false));
}

beforeEach(() => {
  mocks.getProfile.mockReset();
  mocks.setOwnGrade.mockReset();
  mocks.replace.mockReset();
  mocks.getProfile.mockResolvedValue(PROFILE);
  mocks.setOwnGrade.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe("the grade on a student's account page", () => {
  it("shows the grade the server has", async () => {
    await mount();
    expect((screen.getByLabelText("Grade") as HTMLSelectElement).value).toBe("8");
  });

  it("is disabled until the profile has loaded, so a click cannot save over an unknown value", async () => {
    mocks.getProfile.mockReturnValue(new Promise(() => undefined));
    await act(async () => {
      render(<AccountPanel />);
    });
    expect((screen.getByLabelText("Grade") as HTMLSelectElement).disabled).toBe(true);
  });

  it("saves a new grade at once and says so", async () => {
    await mount();
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Grade"), { target: { value: "9" } });
    });
    expect(mocks.setOwnGrade).toHaveBeenCalledWith(9);
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect((screen.getByLabelText("Grade") as HTMLSelectElement).value).toBe("9");
  });

  it("clears the grade with the first option", async () => {
    await mount();
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Grade"), { target: { value: "" } });
    });
    expect(mocks.setOwnGrade).toHaveBeenCalledWith(null);
  });

  it("puts the old grade back when saving fails", async () => {
    mocks.setOwnGrade.mockRejectedValue(new Error("Failed to save the grade"));
    await mount();
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Grade"), { target: { value: "11" } });
    });
    expect(await screen.findByText("Could not save. Please try again.")).toBeTruthy();
    expect((screen.getByLabelText("Grade") as HTMLSelectElement).value).toBe("8");
  });
});
