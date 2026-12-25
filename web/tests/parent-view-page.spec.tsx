import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import i18next, { type TFunction } from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ParentView } from "@/features/parent-view/ParentView";
import zh from "@/locales/zh/app.json";

// 家长打开链接看到的页面：真实的页面、真实的中文文案，只把网络换成假的。
// 页面里什么都没有的东西（聊天内容、照片、点数）也在这里钉住。

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), t: { current: null as TFunction | null } }));

vi.mock("@/shared/api/client", () => ({
  apiFetch: (...args: unknown[]) => mocks.fetch(...args),
  apiUrl: (path: string) => path,
}));
vi.mock("@/features/parent-view/use-chinese-t", () => ({ useChineseT: () => mocks.t.current }));
vi.mock("@/components/brand/Wordmark", () => ({ default: () => <span>DeepTutor</span> }));

const missing: string[] = [];

function answer(status: number, body: unknown = {}) {
  return { ok: status < 400, status, json: async () => body };
}

function view(patch: Record<string, unknown> = {}) {
  const daily = Array.from({ length: 14 }, (_, index) => ({
    date: `2026-12-${String(3 + index).padStart(2, "0")}`,
    questions: index === 11 ? 2 : index === 13 ? 1 : 0,
  }));
  return {
    student_name: "xiaoming",
    grade: 8,
    generated_at: "2026-12-16T04:00:00+00:00",
    week: { days: 2, questions: 3 },
    recent: { days: 3, questions: 4 },
    last_asked_at: "2026-12-16T03:15:00+00:00",
    daily,
    study: { days: 7, answered: 9, first_try: 6, full_solutions: 2 },
    quota: {
      state: "ok",
      plan_name: "标准套餐",
      total_percent: 64,
      week_percent: 35,
      expires_at: "2027-01-15T16:00:00+00:00",
      reset_at: "2026-12-20T16:00:00+00:00",
    },
    ...patch,
  };
}

beforeEach(async () => {
  mocks.fetch.mockReset();
  missing.length = 0;
  const instance = i18next.createInstance();
  await instance.init({
    lng: "zh",
    fallbackLng: false,
    resources: { zh: { app: zh } },
    defaultNS: "app",
    ns: ["app"],
    keySeparator: false,
    nsSeparator: false,
    interpolation: { escapeValue: false },
    saveMissing: true,
    missingKeyHandler: (_lngs, _ns, key) => {
      missing.push(key);
    },
  });
  mocks.t.current = instance.getFixedT("zh") as TFunction;
});
afterEach(cleanup);

describe("the parent page", () => {
  it("shows what the student did this week, a 14-day chart and the quota, in Chinese", async () => {
    mocks.fetch.mockResolvedValue(answer(200, view()));
    render(<ParentView token="tok-123" />);

    expect(await screen.findByRole("heading", { name: "xiaoming 的学习情况" })).toBeTruthy();
    expect(screen.getByText("初二")).toBeTruthy();
    expect(screen.getByText("2 天 · 3 次")).toBeTruthy();
    expect(screen.getByText("3 天 · 4 次")).toBeTruthy();
    expect(screen.getByText("今天 11:15")).toBeTruthy();
    expect(screen.getByText("额度还很充足。")).toBeTruthy();
    expect(screen.getByText("剩余 35%")).toBeTruthy();
    expect(screen.getByText("标准套餐")).toBeTruthy();

    const bars = screen.getAllByTestId("parent-bar");
    expect(bars).toHaveLength(14);
    expect(bars.filter((bar) => bar.getAttribute("data-questions") !== "0")).toHaveLength(2);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe(
      "最近 14 天每天的提问次数：共 3 次，分布在 2 天里",
    );
    expect(screen.getByText(/看不到聊天内容和照片/)).toBeTruthy();
    expect(missing).toEqual([]);
  });

  it("says how many practice questions were right on the first try and how many full solutions were opened", async () => {
    mocks.fetch.mockResolvedValue(answer(200, view()));
    render(<ParentView token="t" />);

    expect(await screen.findByText("做题情况")).toBeTruthy();
    expect(screen.getByText("最近 7 天，包括今天。")).toBeTruthy();
    expect(screen.getByText("独立做对")).toBeTruthy();
    expect(screen.getByText("9 题")).toBeTruthy();
    expect(screen.getByText("6 题")).toBeTruthy();
    expect(screen.getByText("直接看完整解答")).toBeTruthy();
    expect(screen.getByText("2 次")).toBeTruthy();
    expect(missing).toEqual([]);
  });

  it("leaves the practice block out when the server could not read it, instead of showing zeros", async () => {
    mocks.fetch.mockResolvedValue(answer(200, view({ study: null })));
    render(<ParentView token="t" />);
    await screen.findByRole("heading", { name: "xiaoming 的学习情况" });
    expect(screen.queryByText("做题情况")).toBeNull();
    expect(screen.queryByText("0 题")).toBeNull();
  });

  it("asks without sign-in credentials and does not bounce to the login page", async () => {
    mocks.fetch.mockResolvedValue(answer(200, view()));
    render(<ParentView token="a b/c" />);
    await screen.findByRole("heading", { name: "xiaoming 的学习情况" });

    const [url, init] = mocks.fetch.mock.calls[0];
    expect(url).toBe("/api/parent-view/a%20b%2Fc");
    expect(init).toMatchObject({ credentials: "omit", skipAuthRedirect: true, cache: "no-store" });
  });

  it("shows no grade line for a student without a grade and no quota rows without a plan", async () => {
    mocks.fetch.mockResolvedValue(
      answer(200, view({ grade: null, last_asked_at: null, quota: { state: "none", plan_name: null, total_percent: null, week_percent: null, expires_at: null, reset_at: null } })),
    );
    render(<ParentView token="t" />);
    await screen.findByRole("heading", { name: "xiaoming 的学习情况" });
    expect(screen.queryByText("初二")).toBeNull();
    expect(screen.getByText("还没有提问")).toBeTruthy();
    expect(screen.getByText("还没有开通套餐。")).toBeTruthy();
  });

  it("says the link no longer works when the server says 404, without a retry button", async () => {
    mocks.fetch.mockResolvedValue(answer(404, { detail: "Not found" }));
    render(<ParentView token="old" />);
    expect(await screen.findByText("这个链接已经失效")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "重试" })).toBeNull();
    expect(screen.queryByText(/的学习情况/)).toBeNull();
    expect(missing).toEqual([]);
  });

  it("says it cannot open right now on a 503 or a dead network, and tries again on request", async () => {
    mocks.fetch.mockResolvedValueOnce(answer(503));
    render(<ParentView token="t" />);
    expect(await screen.findByText("暂时打不开")).toBeTruthy();

    mocks.fetch.mockResolvedValueOnce(answer(200, view()));
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    await screen.findByRole("heading", { name: "xiaoming 的学习情况" });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);

    cleanup();
    mocks.fetch.mockReset();
    mocks.fetch.mockRejectedValue(new Error("offline"));
    render(<ParentView token="t" />);
    expect(await screen.findByText("暂时打不开")).toBeTruthy();
  });

  it("waits for the Chinese texts instead of flashing English", async () => {
    mocks.t.current = null;
    mocks.fetch.mockResolvedValue(answer(200, view()));
    const { container } = await act(async () => render(<ParentView token="t" />));
    expect(container.querySelector("[aria-busy='true']")).toBeTruthy();
    expect(screen.queryByText(/study record/i)).toBeNull();
    // 但也不是一片空白：和取数时同一副占位，家长不会以为链接坏了。
    expect(screen.getByText("DeepTutor")).toBeTruthy();
    expect(container.querySelectorAll(".animate-pulse")).toHaveLength(3);
  });

  it("puts nothing about chats, photos, models or points on the page", async () => {
    mocks.fetch.mockResolvedValue(answer(200, view()));
    const { container } = render(<ParentView token="t" />);
    await screen.findByRole("heading", { name: "xiaoming 的学习情况" });
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/模型|点数|积分|问了什么|话题/);
  });
});

