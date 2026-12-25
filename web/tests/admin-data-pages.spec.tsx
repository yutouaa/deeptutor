import { useSyncExternalStore } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DataOverview, StudentData, StudentRow } from "@/features/admin-data/api";
import { DataOverviewPage } from "@/features/admin-data/DataOverviewPage";
import { arrangeRows, axisTop, daysQuiet, moneyText, periodFrom, pointsText, studentDataPath, tokenText } from "@/features/admin-data/model";
import { StudentDataPage } from "@/features/admin-data/StudentDataPage";

// 后台「数据总览」和单个学生的数据页。走真实的页面和接口层，只换掉网络。

const { fill } = vi.hoisted(() => ({
  fill: (key: string, options?: Record<string, string | number>) =>
    options ? key.replace(/\{\{(\w+)\}\}/g, (_m, name) => String(options[name] ?? "")) : key,
}));
vi.mock("react-i18next", () => {
  const value = { t: fill, i18n: { language: "zh" } };
  return { useTranslation: () => value };
});
// 和 Next 一样：`history.replaceState` 改了地址，`useSearchParams` 就跟着变。
const moved = new Set<() => void>();
const goTo = (address: string) => window.history.replaceState(null, "", address);
vi.mock("next/navigation", () => ({
  useSearchParams: () =>
    new URLSearchParams(
      useSyncExternalStore(
        (changed) => {
          moved.add(changed);
          return () => moved.delete(changed);
        },
        () => window.location.search,
      ),
    ),
}));

const NOTHING = {
  calls: 0, input_tokens: 0 as number | null, cached_tokens: 0 as number | null, output_tokens: 0 as number | null, tokens_unknown: 0,
  cost_cny: "0.000000" as string | null, cost_unknown: 0, questions: 0, failed: 0, consumed_units: "0",
};
const usage = (over: Partial<typeof NOTHING>) => ({ ...NOTHING, ...over });

const row = (username: string, over: Partial<StudentRow> = {}): StudentRow => ({
  ...NOTHING, account_id: `u_${username}`, username, grade: null, disabled: false,
  created_at: "2026-12-01T00:00:00+00:00", last_asked_at: null, active_days: 0, ...over,
});

const ROWS = [
  row("xiaoming", { questions: 9, failed: 2, input_tokens: 120_000, output_tokens: 3_000, cost_cny: "1.500000", cost_unknown: 1, consumed_units: "1500000", active_days: 2, grade: 8, last_asked_at: "2026-12-25T01:00:00+00:00" }),
  row("xiaohong", { questions: 2, input_tokens: 500_000, cost_cny: null, cost_unknown: 2, active_days: 1, created_at: "2026-12-20T00:00:00+00:00", last_asked_at: "2026-12-13T16:30:00+00:00" }),
  row("xiaogang", { disabled: true }),
];

const DAILY = [
  { ...usage({ questions: 4, cost_cny: "0.500000" }), date: "2026-12-24", new_students: 1, active_students: 2 },
  { ...usage({ questions: 7, failed: 2, cost_cny: null, cost_unknown: 3 }), date: "2026-12-25", new_students: 0, active_students: 1 },
];

const OVERVIEW: DataOverview = {
  days: 7, start_date: "2026-12-19", end_date: "2026-12-25", generated_at: "2026-12-25T10:00:00+08:00",
  students: 3, disabled: 1,
  total: { ...usage({ questions: 11, failed: 2, input_tokens: 620_000, output_tokens: 3_000, cost_cny: "1.500000", cost_unknown: 3, tokens_unknown: 3 }), new_students: 1, active_students: 2 },
  previous: { ...usage({ questions: 5, cost_cny: null, cost_unknown: 1 }), new_students: 0, active_students: 1 },
  daily: DAILY,
  modes: [{ mode: "chat", questions: 8 }, { mode: "deep_solve", questions: 3 }, { mode: "deep_question", questions: 0 }],
  models: [{ ...usage({ calls: 20, cost_cny: "1.500000" }), key: "小鲸鱼", label: "小鲸鱼" }],
  relays: [{ ...usage({ calls: 20, cost_cny: null, cost_unknown: 20 }), key: "p", label: "公司中转" }],
  rows: ROWS,
  removed: usage({ questions: 3 }),
};

const STUDENT = {
  days: 7, start_date: "2026-12-19", end_date: "2026-12-25", generated_at: "2026-12-25T10:00:00+08:00",
  student: ROWS[0], must_change_password: true, previous: usage({ questions: 1 }), previous_active_days: 1, daily: DAILY,
  modes: OVERVIEW.modes, models: OVERVIEW.models, relays: OVERVIEW.relays,
  plan: { account_id: "u_xiaoming", status: "none", plan: null, base: null, week: null, addons: [], totals: null, expires_at: null },
  experience: {
    account_id: "u_xiaoming", username: "xiaoming", disabled: false, questions: 9, failed: 2, stopped: 0, slow: 0, switched: 0,
    typical_wait_seconds: 2.4, slowest_wait_seconds: 5, cache_hit_rate: null, last_asked_at: null, unreadable: false,
    troubles: [{ started_at: "2026-12-25T01:00:00+00:00", mode: "", outcome: "failed", wait_seconds: null, total_seconds: 93, relays: 1 }],
  },
  study: { answered: 6, first_try: 4, full_solutions: 3 },
  parent_link: null,
  wechat: { student: "active", parents: 1, parents_waiting: 1 },
} as unknown as StudentData;

const call = (n: number) => ({
  attempt_id: `a${n}`, operation_id: "o", account_id: "u_xiaoming", username: "xiaoming", profile_id: "p", model_id: "m",
  model_name: "小鲸鱼", relay_name: "公司中转", meter_id: "x", status: "settled", input_tokens: 1_000 + n, cached_tokens: 0, output_tokens: 7,
  upper_bound_units: "1", consumed_units: "24987", cost_cny: "0.024987", created_at: "2026-12-25T01:00:00+00:00", settled_at: null,
  pending_reason: null, manual_action: null, waived: false,
});

let asked: string[] = [];
let answers: Record<string, () => Response>;

beforeEach(() => {
  asked = [];
  answers = {
    "/usage/attempts": () => Response.json({ total: 21, currency: "CNY", items: [call(1), call(2)] }),
    "/data/students/": () => Response.json(STUDENT),
    "/data/export": () => new Response("PK", { headers: { "content-disposition": 'attachment; filename="deeptutor-x.xlsx"' } }),
    "/data?": () => Response.json(OVERVIEW),
  };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push(url);
    return answers[Object.keys(answers).find((part) => url.includes(part)) ?? ""]();
  }));
  goTo("/admin/data");
  const replaceState = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    replaceState(...args);
    moved.forEach((changed) => changed());
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const mount = (page: React.ReactElement) => act(async () => void render(page));
const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

describe("the data overview page", () => {
  it("shows the totals next to the period before, and draws the metric that was picked", async () => {
    await mount(<DataOverviewPage />);
    const trend = screen.getByRole("region", { name: "Daily trend" });
    const questions = within(trend).getByRole("button", { name: /^Questions asked/ });
    expect(questions.getAttribute("aria-pressed")).toBe("true");
    expect(questions.textContent).toBe("Questions asked11Before: 5");
    // 上一期的费用一次都不知道：写未知，不写 ¥0。
    expect(within(trend).getByRole("button", { name: /^Cost/ }).textContent).toBe("Cost¥1.50Before: Unknown cost");
    expect(screen.getAllByTestId("day-bar")).toHaveLength(2);

    await click(/^Cost/);
    expect(screen.getAllByTestId("day-bar")).toHaveLength(1);
    // 默认停在今天；今天的费用不知道，按左键退到昨天。
    const chart = screen.getByRole("group", { name: /^Daily chart/ });
    expect(trend.textContent).toContain("Cost Unknown cost");
    fireEvent.keyDown(chart, { key: "ArrowLeft" });
    expect(trend.textContent).toContain("Cost ¥0.50");
  });

  it("lists every day in the table, newest first, with unknown cost kept unknown", async () => {
    await mount(<DataOverviewPage />);
    const [, today, yesterday] = within(screen.getByRole("table", { name: "Daily numbers", hidden: true })).getAllByRole("row", { hidden: true });
    expect(today.textContent).toBe("12月25日周五017200Unknown cost");
    expect(yesterday.textContent).toBe("12月24日周四124000¥0.50");
  });

  it("says once how many calls are missing from the totals", async () => {
    await mount(<DataOverviewPage />);
    expect(screen.getByText("The final usage of 3 calls was never reported, so their tokens and cost are not included.")).toBeTruthy();
  });

  it("gives every student a line that links to their own page, deleted accounts last", async () => {
    await mount(<DataOverviewPage />);
    const rows = screen.getAllByTestId("data-row");
    expect(rows.map((line) => within(line).getByRole("link").textContent)).toEqual(["xiaoming", "xiaohong", "xiaogang"]);
    expect(within(rows[0]).getByRole("link").getAttribute("href")).toBe("/admin/data/u_xiaoming");
    expect(rows[0].textContent).toContain("2 not answered");
    expect(rows[0].textContent).toContain("初二");
    expect(within(rows[1]).getByText("Unknown cost")).toBeTruthy();
    expect(within(rows[1]).getAllByText("11 days ago")).not.toHaveLength(0);
    expect(within(rows[2]).getAllByText("Never asked")).not.toHaveLength(0);
    expect(screen.getByTestId("data-row-removed").textContent).toContain("Deleted accounts");

    await act(async () => void fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "quiet" } }));
    expect(screen.getAllByTestId("data-row").map((line) => within(line).getByRole("link").textContent)).toEqual(["xiaogang", "xiaohong", "xiaoming"]);
    await act(async () => void fireEvent.change(screen.getByLabelText("Search users"), { target: { value: "HONG" } }));
    expect(screen.getAllByTestId("data-row")).toHaveLength(1);
    expect(screen.queryByTestId("data-row-removed")).toBeNull();
  });

  it("keeps the chosen period in the address and on the links", async () => {
    await mount(<DataOverviewPage />);
    answers["/data?"] = () => Response.json({ ...OVERVIEW, days: 30 });
    await click("Last 30 days");
    expect(asked.at(-1)).toContain("days=30");
    expect(window.location.search).toBe("?days=30");
    expect(within(screen.getAllByTestId("data-row")[0]).getByRole("link").getAttribute("href")).toBe("/admin/data/u_xiaoming?days=30");
    // 点导航里的「数据总览」：地址回到默认的，页面也跟着回去。
    await act(async () => goTo("/admin/data"));
    expect(screen.getByRole("button", { name: "Last 7 days" }).getAttribute("aria-pressed")).toBe("true");
    expect(asked.at(-1)).toContain("days=7");
  });

  it("lets a finger slide along the chart to find a day", async () => {
    await mount(<DataOverviewPage />);
    const picker = screen.getByTestId("day-picker");
    picker.getBoundingClientRect = () => ({ left: 100, width: 200 }) as DOMRect;
    const trend = screen.getByRole("region", { name: "Daily trend" });
    fireEvent.pointerDown(picker, { clientX: 120 });
    expect(trend.textContent).toContain("Questions asked 4");
    fireEvent.pointerMove(picker, { clientX: 290 });
    expect(trend.textContent).toContain("Questions asked 7");
    fireEvent.pointerMove(picker, { clientX: 20 }); // 滑出左边：停在第一天
    expect(trend.textContent).toContain("Questions asked 4");
  });

  it("does not write 0 for tokens nobody reported", async () => {
    const lost = usage({ calls: 1, input_tokens: null, cached_tokens: null, output_tokens: null, tokens_unknown: 1, cost_cny: null, cost_unknown: 1 });
    answers["/data?"] = () =>
      Response.json({
        ...OVERVIEW,
        daily: [DAILY[0], { ...DAILY[1], ...lost }],
        models: [{ ...lost, key: "m", label: "小鲸鱼" }],
        rows: [row("xiaohong", lost)],
      });
    await mount(<DataOverviewPage />);
    expect(within(screen.getByTestId("data-row")).getAllByText("Unknown cost")).toHaveLength(2);
    expect(screen.getByText("1 calls · tokens not known · cost of 1 not known")).toBeTruthy();
    const [, today] = within(screen.getByRole("table", { name: "Daily numbers", hidden: true })).getAllByRole("row", { hidden: true });
    expect(today.textContent).toBe("12月25日周五0100Unknown costUnknown costUnknown cost");
  });

  it("keeps the last numbers when a refresh fails, and says so", async () => {
    await mount(<DataOverviewPage />);
    answers["/data?"] = () => new Response("{}", { status: 503 });
    await click("Refresh");
    expect(screen.getByRole("alert").textContent).toContain("could not be refreshed");
    expect(screen.getAllByTestId("data-row")).toHaveLength(3);
    answers["/data?"] = () => Response.json(OVERVIEW);
    await click("Retry");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("never shows a failed first load as no students", async () => {
    answers["/data?"] = () => new Response("{}", { status: 503 });
    await mount(<DataOverviewPage />);
    expect(screen.getByRole("alert").textContent).toContain("could not be loaded");
    expect(screen.queryByText("No student users yet")).toBeNull();
  });

  it("downloads the workbook under the name the server gave", async () => {
    const saved: string[] = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    await mount(<DataOverviewPage />);
    await click("Export to Excel");
    expect(asked.at(-1)).toContain("/api/plans/admin/data/export?days=7");
    expect(saved).toEqual(["deeptutor-x.xlsx"]);
    answers["/data/export"] = () => new Response("{}", { status: 500 });
    await click("Export to Excel");
    expect(screen.getByRole("alert").textContent).toContain("could not be made");
  });
});

describe("the page of one student", () => {
  it("puts usage, plan, waits, practice, family and every call on one page", async () => {
    goTo("/admin/data/u_xiaoming?days=30");
    await mount(<StudentDataPage accountId="u_xiaoming" />);
    expect(asked[0]).toContain("/data/students/u_xiaoming?days=30");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("xiaoming");
    expect(screen.getByRole("link", { name: "Data overview" }).getAttribute("href")).toBe("/admin/data?days=30");
    expect(screen.getByRole("link", { name: "Manage the plan" }).getAttribute("href")).toBe("/admin/plans?account=u_xiaoming");
    expect(screen.getByText("No plan yet")).toBeTruthy();
    expect(screen.getByText("No answer, gave up after 1 min 33 s")).toBeTruthy();
    const fact = (label: string) => screen.getByText(label).parentElement?.querySelector("dd")?.textContent;
    expect(fact("Practice questions done")).toBe("6");
    expect(fact("Initial password")).toBe("Not changed yet");
    // 读不出来就说读不出来，不写成「没有」。
    expect(fact("Parent link")).toBe("Could not be read");
    expect(fact("Parents' WeChat")).toBe("1 connected · 1 not finished");
  });

  it("pages through the calls made up to the moment the numbers were taken", async () => {
    await mount(<StudentDataPage accountId="u_xiaoming" />);
    const first = new URL(asked[1], "http://x").searchParams;
    expect(Object.fromEntries(first)).toMatchObject({
      account_id: "u_xiaoming", since: "2026-12-18T16:00:00.000Z", until: "2026-12-25T10:00:00+08:00", offset: "0", limit: "20",
    });
    expect(screen.getByText("1,001")).toBeTruthy();
    expect(screen.getAllByText("¥0.025")).toHaveLength(2);
    await click("Next page");
    expect(new URL(asked.at(-1) ?? "", "http://x").searchParams.get("offset")).toBe("20");
    expect(screen.getByText("21–21 / 21")).toBeTruthy();
  });

  it("does not call the old page the new one when turning the page fails", async () => {
    await mount(<StudentDataPage accountId="u_xiaoming" />);
    const works = answers["/usage/attempts"];
    answers["/usage/attempts"] = () => new Response("{}", { status: 503 });
    await click("Next page");
    expect(screen.getByRole("alert").textContent).toBe("The calls could not be loaded.");
    expect(screen.getByText("1–20 / 21")).toBeTruthy();
    answers["/usage/attempts"] = works;
    await click("Next page"); // 再按一次就是重试同一页，不会跳过去
    expect(new URL(asked.at(-1) ?? "", "http://x").searchParams.get("offset")).toBe("20");
    expect(screen.getByText("21–21 / 21")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says the account is gone instead of asking to try again", async () => {
    answers["/data/students/"] = () => Response.json({ detail: { code: "account_missing", message: "x" } }, { status: 404 });
    await mount(<StudentDataPage accountId="u_left" />);
    expect(screen.getByText(/There is no such student/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("numbers and dates", () => {
  it("writes money, points and tokens so that small amounts are not zero", () => {
    const zh = "zh-CN";
    expect([0, 0.00053, 0.024987, 0.64, 1234.5].map((value) => moneyText(value, zh))).toEqual(["¥0", "¥0.00053", "¥0.025", "¥0.64", "¥1,234.50"]);
    expect(["0", "1500000", "5576801"].map((units) => pointsText(units, zh))).toEqual(["0", "1.5", "5.58"]);
    expect([0, 9_876, 123_456, 13_108_000].map((value) => tokenText(value, zh))).toEqual(["0", "9,876", "12.3万", "1310.8万"]);
  });

  it("counts quiet days by Beijing dates", () => {
    // 北京时间 24 日 23:59 问的，25 日 00:01 看：昨天。
    expect(daysQuiet("2026-12-24T15:59:00+00:00", "2026-12-25T00:01:00+08:00")).toBe(1);
    expect(daysQuiet("2026-12-24T16:30:00+00:00", "2026-12-25T10:00:00+08:00")).toBe(0);
    expect(daysQuiet(null, "2026-12-25T10:00:00+08:00")).toBeNull();
  });

  it("picks round axis ends and known periods", () => {
    expect([0, 1, 3, 78, 100, 101].map((value) => axisTop(value, "count"))).toEqual([1, 1, 4, 100, 100, 200]);
    expect(axisTop(0.03, "money")).toBeCloseTo(0.04);
    expect(["90", "8", null].map(periodFrom)).toEqual([90, 7, 7]);
    expect(studentDataPath("u_x", 7)).toBe("/admin/data/u_x");
  });

  it("orders students the way the menu says", () => {
    const names = (sort: Parameters<typeof arrangeRows>[1]) => arrangeRows(ROWS, sort, "").map((line) => line.username);
    expect(names("cost")[0]).toBe("xiaoming");
    expect(names("tokens")[0]).toBe("xiaohong");
    expect(names("newest")[0]).toBe("xiaohong");
  });
});
