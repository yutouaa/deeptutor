import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountPanel } from "@/features/student-shell/AccountPanel";

// 账号页的先后：资料、学习情况、家长链接、微信各取各的，页面不能一段段往下跳，
// 「退出登录」不能在学生伸手去点的时候被顶走，也不能因为一个请求卡住就一直不出来。

const mocks = vi.hoisted(() => ({
  getProfile: vi.fn(),
  parentLink: vi.fn(),
  notes: vi.fn(),
  wechat: vi.fn(),
  logout: vi.fn(),
  replace: vi.fn(),
  params: { current: new URLSearchParams() },
}));

vi.mock("@/lib/profile-api", () => ({
  getProfile: mocks.getProfile,
  getOwnParentLinkActive: mocks.parentLink,
  getOwnLearningNotes: mocks.notes,
  setOwnGrade: vi.fn(),
  changeOwnPassword: vi.fn(),
}));
vi.mock("@/lib/wechat-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/wechat-api")>()),
  getWechatOverview: mocks.wechat,
}));
vi.mock("@/lib/auth", () => ({ logout: mocks.logout }));
vi.mock("@/hooks/useAuthStatus", () => ({ useAuthStatus: () => ({ userId: "u1" }) }));
vi.mock("@/components/UserAvatar", () => ({ UserAvatar: () => <span data-testid="avatar" /> }));
vi.mock("@/features/student-shell/HomeScreenCard", () => ({ HomeScreenCard: () => null }));
vi.mock("next/navigation", () => {
  const router = { replace: mocks.replace };
  return { useRouter: () => router, useSearchParams: () => mocks.params.current };
});
const { value } = vi.hoisted(() => ({
  value: { t: (key: string) => key, i18n: { language: "en" } },
}));
vi.mock("react-i18next", () => ({ useTranslation: () => value }));

const PROFILE = {
  id: "u1",
  username: "xiaoming",
  role: "user" as const,
  created_at: "2026-12-01T00:00:00Z",
  must_change_password: false,
  can_change_password: true,
  grade: 8,
};
const WECHAT = { enabled: true, bots: [], max_parent_bots: 2, guardian_confirmation_needed: true };

const never = () => new Promise<never>(() => undefined);

/** 让承诺链跑完，并把假计时器推进 `ms` 毫秒。 */
async function flush(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function mount() {
  await act(async () => {
    render(<AccountPanel />);
  });
  await flush();
}

const signOut = () => screen.getByRole("button", { name: "Sign out" });
const signOutHeld = () => screen.getByTestId("sign-out").classList.contains("invisible");
const cards = () => screen.getByTestId("parent-link-notice").parentElement!;

beforeEach(() => {
  vi.useFakeTimers();
  mocks.params.current = new URLSearchParams();
  mocks.getProfile.mockReset().mockResolvedValue(PROFILE);
  mocks.parentLink.mockReset().mockResolvedValue(true);
  mocks.notes.mockReset().mockResolvedValue({ enabled: true, notes: [] });
  mocks.wechat.mockReset().mockResolvedValue(WECHAT);
  mocks.logout.mockReset().mockResolvedValue(undefined);
  mocks.replace.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the cards above “Sign out”", () => {
  it("come out together with it once every answer is in", async () => {
    let answer: (overview: typeof WECHAT) => void = () => undefined;
    mocks.wechat.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await mount();
    expect(cards()).not.toBeVisible();
    expect(signOutHeld()).toBe(true);

    answer(WECHAT);
    await flush();
    expect(cards()).toBeVisible();
    expect(screen.getByTestId("wechat-card")).toBeVisible();
    expect(signOutHeld()).toBe(false);
  });

  it("do not wait forever for a request that hangs", async () => {
    mocks.wechat.mockReturnValue(never());
    await mount();
    await flush(1_400);
    expect(signOutHeld()).toBe(true);
    await flush(100);
    expect(signOutHeld()).toBe(false);
    expect(cards()).toBeVisible();
  });

  it("do not hold anything back when every request fails", async () => {
    mocks.notes.mockRejectedValue(new Error("down"));
    mocks.parentLink.mockRejectedValue(new Error("down"));
    mocks.wechat.mockRejectedValue(new Error("down"));
    await mount();
    expect(signOutHeld()).toBe(false);
  });

  it("are left out at the first sign-in, where “Sign out” is there from the start", async () => {
    mocks.params.current = new URLSearchParams("change=1");
    mocks.getProfile.mockReturnValue(never());
    await mount();
    expect(signOutHeld()).toBe(false);
    expect(screen.queryByTestId("parent-link-notice")).toBeNull();
  });
});

describe("before the profile has arrived", () => {
  const placeholders = () => document.querySelectorAll("header [aria-hidden='true']").length;

  it("keeps the place of the avatar and the name", async () => {
    let answer: (profile: typeof PROFILE) => void = () => undefined;
    mocks.getProfile.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await mount();
    expect(placeholders()).toBe(2);

    answer(PROFILE);
    await flush();
    expect(placeholders()).toBe(0);
    expect(screen.getByTestId("avatar")).toBeTruthy();
    expect(screen.getByText("xiaoming")).toBeTruthy();
  });

  it("stops pretending to load when the profile cannot be read", async () => {
    mocks.getProfile.mockRejectedValue(new Error("down"));
    await mount();
    expect(placeholders()).toBe(0);
  });
});

describe("signing out", () => {
  it("takes one tap: the button is busy until the sign-in page opens", async () => {
    let done: () => void = () => undefined;
    mocks.logout.mockReturnValue(new Promise<void>((resolve) => (done = resolve)));
    await mount();
    fireEvent.click(signOut());
    expect(signOut()).toBeDisabled();
    fireEvent.click(signOut());
    expect(mocks.logout).toHaveBeenCalledTimes(1);

    done();
    await flush();
    expect(mocks.replace).toHaveBeenCalledWith("/login");
  });

  it("gives the button back when it did not work", async () => {
    mocks.logout.mockRejectedValue(new Error("boom"));
    await mount();
    fireEvent.click(signOut());
    await flush();
    expect(signOut()).toBeEnabled();
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});
