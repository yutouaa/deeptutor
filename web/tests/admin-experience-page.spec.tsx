import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ExperienceReport, StudentExperience } from "@/features/admin-experience/api";
import { troubleText, waitText } from "@/features/admin-experience/model";
import { StudentExperiencePage } from "@/features/admin-experience/StudentExperiencePage";

// 后台「学生体验」页：每个学生等了多久、哪几次没答成。走真实的页面和接口层，只换掉网络。

const { fill } = vi.hoisted(() => ({
  fill: (key: string, options?: Record<string, string | number>) =>
    options ? key.replace(/\{\{(\w+)\}\}/g, (_m, name) => String(options[name] ?? "")) : key,
}));
vi.mock("react-i18next", () => {
  const value = { t: fill, i18n: { language: "en" } };
  return { useTranslation: () => value };
});
const t = fill as never;

const student = (over: Partial<StudentExperience>): StudentExperience => ({
  account_id: over.username ?? "x",
  username: "x",
  disabled: false,
  questions: 4,
  failed: 0,
  stopped: 0,
  slow: 0,
  switched: 0,
  typical_wait_seconds: 2.4,
  slowest_wait_seconds: 5,
  cache_hit_rate: null,
  last_asked_at: "2026-12-22T09:30:00+00:00",
  unreadable: false,
  troubles: [],
  ...over,
});

const REPORT: ExperienceReport = {
  days: 7,
  slow_seconds: 20,
  total: {
    questions: 9,
    failed: 2,
    stopped: 0,
    slow: 1,
    switched: 1,
    typical_wait_seconds: 3.2,
    slowest_wait_seconds: 41.2,
    cache_hit_rate: 0.675,
  },
  students: [
    student({
      username: "xiaoming",
      failed: 2,
      switched: 1,
      troubles: [
        { started_at: "2026-12-22T09:30:00+00:00", mode: "deep_solve", outcome: "failed", wait_seconds: null, total_seconds: 93, relays: 2 },
        { started_at: "2026-12-22T09:00:00+00:00", mode: "", outcome: "failed", wait_seconds: null, total_seconds: 0.1, relays: 0 },
      ],
    }),
    student({ username: "xiaohong", unreadable: true, typical_wait_seconds: null, slowest_wait_seconds: null }),
    student({ username: "xiaogang", questions: 0, last_asked_at: null }),
  ],
};

let asked: string[] = [];
let answer: () => Response;

beforeEach(() => {
  asked = [];
  answer = () => Response.json(REPORT);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      asked.push(String(input instanceof Request ? input.url : input));
      return answer();
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mount = () => act(async () => void render(<StudentExperiencePage />));

describe("the student experience page", () => {
  it("lists every student in the order the server gave, with a plain verdict", async () => {
    await mount();
    const rows = screen.getAllByTestId("experience-row");
    expect(rows.map((row) => within(row).getByRole("heading").textContent)).toEqual(["xiaoming", "xiaohong", "xiaogang"]);
    expect(within(rows[0]).getByText("Some questions got no answer")).toBeTruthy();
    expect(within(rows[1]).getByText("All answered normally")).toBeTruthy();
    expect(within(rows[2]).getByText("No questions in this period")).toBeTruthy();
  });

  it("says which questions failed and why, and keeps unknown numbers unknown", async () => {
    await mount();
    const [ming, hong] = screen.getAllByTestId("experience-row");
    expect(within(ming).getByText("No answer, gave up after 1 min 33 s")).toBeTruthy();
    expect(within(ming).getByText("Not sent: usually out of points, or the model is switched off")).toBeTruthy();
    expect(within(ming).getByText("switched relay")).toBeTruthy();
    expect(within(hong).getAllByText("—").length).toBe(3);
    expect(within(hong).getByText(/could not be read/)).toBeTruthy();
    expect(screen.getByText("68%")).toBeTruthy();
  });

  it("asks again for another time range and marks it as chosen", async () => {
    await mount();
    expect(asked).toHaveLength(1);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Last 30 days" })));
    expect(asked[1]).toContain("days=30");
    expect(screen.getByRole("button", { name: "Last 30 days" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Last 7 days" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("says so when the summary cannot be loaded, and recovers on refresh", async () => {
    answer = () => new Response("{}", { status: 503 });
    await mount();
    expect(screen.getByText(/could not be loaded/)).toBeTruthy();
    answer = () => Response.json(REPORT);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Refresh" })));
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
    expect(screen.getAllByTestId("experience-row")).toHaveLength(3);
  });
});

describe("the wording of one question", () => {
  const base = { started_at: "2026-12-22T09:00:00+00:00", mode: "", relays: 1 } as const;

  it("tells a long wait, a give-up and a broken answer apart", () => {
    expect(troubleText(t, { ...base, outcome: "completed", wait_seconds: 31, total_seconds: 40 })).toBe("Waited 31 s for the first word");
    expect(troubleText(t, { ...base, outcome: "cancelled", wait_seconds: null, total_seconds: 45 })).toBe(
      "Stopped by the student after 45 s with no words yet",
    );
    expect(troubleText(t, { ...base, outcome: "failed", wait_seconds: 2, total_seconds: 30 })).toBe("Broke off partway, after 30 s");
  });

  it("rounds times the way people read them", () => {
    expect([null, 2.44, 9.97, 59.6, 93].map((seconds) => waitText(t, seconds))).toEqual(["—", "2.4 s", "10 s", "1 min 0 s", "1 min 33 s"]);
  });
});
