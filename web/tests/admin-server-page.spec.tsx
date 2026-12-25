import { useSyncExternalStore } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { IncidentScene, LoadIncident, LoadPoint, ServerLoad, ServerMoment, ServerSample } from "@/features/admin-server/api";
import {
  areaPath, causeText, chartTop, culpritText, linePath, momentHref, percent, routeText, secondsText, size, viewFrom, worstText,
} from "@/features/admin-server/model";
import { ServerPage } from "@/features/admin-server/ServerPage";

// 后台「服务器」页。走真实的页面和接口层，只换掉网络和剪贴板。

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
const { copyText } = vi.hoisted(() => ({ copyText: vi.fn() }));
vi.mock("@/lib/clipboard", () => ({ copyText }));

const GB = 1024 ** 3;
const SAMPLE: ServerSample = {
  at: "2026-12-25T04:00:00+00:00", cores: 4, cpu: 12.4, app_cpu: 8, backend_cpu: 6, steal: 0, wait_cpu: 0, wait_memory: null, wait_disk: 1.2,
  memory_used: 2 * GB, memory_total: 4 * GB, app_memory: GB, backend_memory: 600 * 1024 ** 2, swap_used: 0,
  disk_free: 10 * GB, disk_total: 40 * GB, disk_busy: 3, lag: 0.02, turns: 1, requests: 5, sockets: 3, threads: 40, files: null,
  slowest: { route: "GET /api/sessions/{session_id}", seconds: 0.4 },
  programs: [
    { name: "backend", cpu: 6, memory: 600 * 1024 ** 2, count: 1, ours: true },
    { name: "mysqld", cpu: 3, memory: 200 * 1024 ** 2, count: 2, ours: false },
  ],
};
const moment = (over: Partial<ServerSample> = {}, questions: ServerMoment["questions"] = []): ServerMoment => ({
  at: "2026-12-25T04:00:00+00:00", sample: { ...SAMPLE, ...over }, questions,
});

const START = Date.parse("2026-12-24T04:00:00Z");
/** 四格，第三格没有记录。 */
const POINTS: LoadPoint[] = [
  { cpu: 10, cpu_peak: 20, app_cpu: 5, memory: 50, app_memory: 25, lag: 0.01, turns: 0 },
  { cpu: 95, cpu_peak: 100, app_cpu: 90, memory: 52, app_memory: 26, lag: 4.6, turns: 3 },
  { cpu: null, cpu_peak: null, app_cpu: null, memory: null, app_memory: null, lag: null, turns: null },
  { cpu: 12, cpu_peak: 15, app_cpu: 6, memory: 51, app_memory: 25, lag: 0.02, turns: 1 },
].map((point, index) => ({ at: new Date(START + index * 300_000).toISOString(), ...point }));

const incident = (over: Partial<LoadIncident> = {}): LoadIncident => ({
  id: 7, kind: "stall", started_at: "2026-12-24T04:06:00+00:00", ended_at: "2026-12-24T04:06:31+00:00", worst: 4.6, times: 3,
  cause: "code_busy", culprit: "deeptutor/services/session/sqlite_store.py:10 read", ...over,
});
const LOAD: ServerLoad = {
  range: "day", generated_at: "2026-12-25T04:00:00+00:00", start_at: "2026-12-24T04:00:00+00:00", end_at: "2026-12-25T04:00:00+00:00",
  step_seconds: 300, recording: true, recording_since: "2026-12-20T00:00:00+00:00", now: moment(), points: POINTS,
  incidents: [incident(), incident({ id: 6, kind: "cpu", started_at: "2026-12-24T04:01:00+00:00", ended_at: null, worst: 97, times: 1, cause: "ours", culprit: "web" })],
  incident_count: 2,
};
const SCENE: IncidentScene = {
  incident: LOAD.incidents[0], cpu_seconds: 4.4, gc_seconds: 0,
  stacks: [{ seen: 9, frames: ["deeptutor/api/routers/sessions.py:1 get", "json/decoder.py:353 raw_decode"] }],
  others: ["deeptutor/services/memory/index.py:88 rebuild"],
  waiting: [{ route: "GET /api/sessions/{session_id}", seconds: 4.5 }, { route: "?", seconds: 0.8 }],
  moment: moment({ lag: 4.6 }), text: "现场全文",
};

let asked: string[] = [];
let answers: Record<string, () => Response | Promise<Response>>;

beforeEach(() => {
  asked = [];
  copyText.mockReset().mockResolvedValue(undefined);
  answers = {
    "/server-load/moment": () =>
      Response.json({
        ...moment({ cpu: 95, lag: 4.6 }, [
          { account_id: "u_1", username: "xiaoming", is_admin: false, mode: "chat", started_at: "2026-12-24T04:05:50+00:00", finished_at: null },
          { account_id: "u_2", username: null, is_admin: false, mode: "chat", started_at: "2026-12-24T04:05:00+00:00", finished_at: "2026-12-24T04:06:10+00:00" },
          { account_id: "admin", username: "yu", is_admin: true, mode: "chat", started_at: "2026-12-24T04:05:00+00:00", finished_at: "2026-12-24T04:06:10+00:00" },
        ]),
        at: "2026-12-24T04:06:10+00:00",
      }),
    "/server-load/incidents/": () => Response.json(SCENE),
    "/server-load/export": () => new Response("PK", { headers: { "content-disposition": 'attachment; filename="deeptutor-server-x.xlsx"' } }),
    "/server-load?": () => Response.json(LOAD),
  };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push(url.replace(/[?&]dt_workspace=$/, ""));
    return answers[Object.keys(answers).find((part) => url.includes(part)) ?? ""]();
  }));
  Element.prototype.scrollIntoView = vi.fn();
  window.history.replaceState(null, "", "/admin/server");
  const replaceState = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    replaceState(...args);
    moved.forEach((changed) => changed());
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const mount = () => act(async () => void render(<ServerPage />));
const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const region = (name: string) => screen.getByRole("region", { name });
const params = () => new URLSearchParams(window.location.search);
/** 点第一张图的第几格。 */
async function tap(slot: number) {
  const area = screen.getAllByTestId("time-picker")[0];
  vi.spyOn(area, "getBoundingClientRect").mockReturnValue({ left: 0, width: POINTS.length * 10 } as DOMRect);
  await act(async () => void fireEvent.pointerUp(area, { clientX: slot * 10 + 5 }));
}

describe("the server page", () => {
  it("shows what is going on now beside the charts, with the last recorded numbers read out", async () => {
    await mount();
    expect(asked).toEqual([expect.stringMatching(/\/api\/server-load\?range=day$/)]);
    const now = region("Right now");
    expect(now.textContent).toContain("CPU12%this app 8%, backend 6%");
    expect(now.textContent).toContain("Memory in use50%2.0 GB of 4.0 GB, this app 1.0 GB");
    expect(now.textContent).toContain("10.0 GB left");
    // 读不到的写「—」，不写 0。
    expect(now.textContent).toContain("memory —, disk 1.2%");
    expect(now.textContent).toContain("— open files and connections");
    // 自己的程序写成人话，别的程序照原名并写明不是本应用。
    expect(within(now).getByText("Backend program")).toBeTruthy();
    expect(within(now).getByText("mysqld").parentElement?.textContent ?? now.textContent).toContain("×2not this app");
    expect(within(now).getByText("None")).toBeTruthy();

    const charts = region("Server charts");
    expect(charts.textContent).toContain("Whole machine12%");
    expect(charts.textContent).toContain("Busiest 10 seconds15%");
    expect(within(charts).getAllByTestId("incident-mark")).toHaveLength(2);
  });

  it("reads out any time with the arrow keys, and says so where nothing was recorded", async () => {
    await mount();
    const charts = region("Server charts");
    const chart = within(charts).getByRole("group", { name: /^Server charts\./ });
    fireEvent.keyDown(chart, { key: "ArrowLeft" });
    expect(charts.textContent).toContain("nothing recorded");
    expect(charts.textContent).toContain("Whole machine—");
    fireEvent.keyDown(chart, { key: "ArrowLeft" });
    expect(charts.textContent).not.toContain("nothing recorded");
    expect(charts.textContent).toContain("Longest backend stall4.6 s");
    await act(async () => void fireEvent.keyDown(chart, { key: "Enter" }));
    expect(params().get("at")).toBe(POINTS[1].at);
  });

  it("opens the moment that was tapped, keeps it in the address, and goes back to now", async () => {
    await mount();
    await tap(1);
    expect(params().get("at")).toBe(POINTS[1].at);
    expect(params().get("seconds")).toBe("300");
    expect(asked.at(-1)).toContain(`moment?at=${encodeURIComponent(POINTS[1].at)}&seconds=300`);

    const then = region("What was going on");
    expect(then.textContent).toContain("The most strained 10 seconds in the time you picked.");
    expect(within(then).getByRole("link", { name: "xiaoming" }).getAttribute("href")).toBe("/admin/data/u_1");
    expect(within(then).getByRole("link", { name: "Deleted account" })).toBeTruthy();
    expect(then.textContent).toContain("Administrator");
    expect(then.textContent).not.toContain("yu");
    expect(then.textContent).toContain("not finished");

    await click("See this hour");
    expect(params().get("range")).toBe("hour");
    expect(asked.some((url) => url.includes("range=hour&until="))).toBe(true);

    await click("Close");
    expect(params().get("at")).toBeNull();
    expect(region("Right now")).toBeTruthy();
  });

  it("moves to the period before and back, never past now", async () => {
    await mount();
    expect(screen.getByRole("button", { name: "Later" })).toHaveProperty("disabled", true);
    await click("Earlier");
    expect(params().get("until")).toBe("2026-12-24T04:00:00.000Z");
    answers["/server-load?"] = () => Response.json({ ...LOAD, start_at: "2026-12-23T04:00:00+00:00", end_at: "2026-12-24T04:00:00+00:00" });
    await click("Refresh");
    await click("Later");
    expect(params().get("until")).toBeNull();
  });

  it("refreshes by itself while looking at now, and not while looking at the past", async () => {
    vi.useFakeTimers();
    await mount();
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
    expect(asked).toHaveLength(2);
    await click("Earlier");
    const before = asked.length;
    await act(async () => void (await vi.advanceTimersByTimeAsync(90_000)));
    expect(asked).toHaveLength(before);
  });

  it("opens a stall: where the code stood, who was waiting, and a text to copy", async () => {
    await mount();
    const row = screen.getByRole("button", { name: /^Backend stalled/ });
    expect(row.textContent).toContain("3 times, 4.6 s at the longest");
    expect(row.textContent).toContain("Our code was computing");
    expect(row.textContent).toContain("deeptutor/services/session/sqlite_store.py:10 read");
    const cpu = screen.getByRole("button", { name: /^CPU maxed out/ });
    expect(cpu.textContent).toContain("still going on");
    expect(cpu.textContent).toContain("Web page program");

    await act(async () => void fireEvent.click(row));
    expect(asked.at(-1)).toMatch(/\/server-load\/incidents\/7$/);
    expect(screen.getByText("json/decoder.py:353 raw_decode")).toBeTruthy();
    expect(screen.getByText("(not assigned yet)")).toBeTruthy();
    await click("Copy what happened");
    expect(copyText).toHaveBeenCalledWith("现场全文");
    expect(screen.getByText("Copied")).toBeTruthy();

    await click("See the hour around it");
    expect(params().get("range")).toBe("hour");
    expect(params().get("at")).toBe("2026-12-24T04:06:00.000Z");
    expect(params().get("seconds")).toBe("31");
  });

  it("says it when the text could not be copied", async () => {
    copyText.mockRejectedValue(new Error("no clipboard"));
    await mount();
    await click(/^Backend stalled/);
    await click("Copy what happened");
    expect(screen.getByText("Copy failed")).toBeTruthy();
  });

  it("does not draw a period without records as zero", async () => {
    answers["/server-load?"] = () =>
      Response.json({ ...LOAD, points: POINTS.map(({ at }) => ({ ...POINTS[2], at })), incidents: [], incident_count: 0 });
    await mount();
    expect(screen.getByText("Nothing was recorded in this period.")).toBeTruthy();
    expect(screen.queryAllByTestId("time-picker")).toHaveLength(0);
    expect(screen.getByText("Nothing in this period")).toBeTruthy();
  });

  it("says when the server is not being recorded", async () => {
    answers["/server-load?"] = () =>
      Response.json({ ...LOAD, recording: false, recording_since: null, now: null, points: [], incidents: [], incident_count: 0 });
    await mount();
    expect(screen.getByText(/^The server is not being recorded right now/)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Right now" })).toBeNull();
  });

  it("keeps the last numbers when a refresh fails, and says they are old", async () => {
    await mount();
    answers["/server-load?"] = () => new Response("{}", { status: 500 });
    await click("Refresh");
    expect(screen.getByText("The numbers could not be refreshed. What you see is from the last time.")).toBeTruthy();
    expect(region("Server charts")).toBeTruthy();
  });

  it("exports the period on screen, and says it when that fails", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined }));
    window.history.replaceState(null, "", "/admin/server?range=week");
    await mount();
    await click("Export to Excel");
    expect(asked.at(-1)).toMatch(/\/server-load\/export\?range=week$/);
    answers["/server-load/export"] = () => new Response("{}", { status: 500 });
    await click("Export to Excel");
    expect(screen.getByText("The Excel file could not be made. Try again in a moment.")).toBeTruthy();
  });

  it("has the same numbers as a table, without the empty slots", async () => {
    await mount();
    const table = screen.getByText("View as a table").closest("details") as HTMLDetailsElement;
    await act(async () => {
      table.open = true;
      fireEvent(table, new Event("toggle"));
    });
    const rows = within(within(table).getByRole("table", { name: "Server numbers" })).getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(rows[2].textContent).toContain("95%100%90%52%26%4.6 s3");
  });
});

describe("how the numbers are written", () => {
  const t = fill as never;
  it("keeps unknown apart from zero", () => {
    expect([percent(null), percent(0), percent(0.24), percent(9.96), percent(63.4)]).toEqual(["—", "0%", "0.2%", "10%", "63%"]);
    expect([size(null), size(0), size(300 * 1024 ** 2), size(1.5 * GB)]).toEqual(["—", "0 MB", "300 MB", "1.5 GB"]);
    expect([null, 0, 0.034, 4.62, 59.99, 700, 7_260].map((value) => secondsText(t, value))).toEqual([
      "—", "0 s", "0.03 s", "4.6 s", "60 s", "11 min 40 s", "2 h 1 min",
    ]);
  });

  it("describes each kind of trouble", () => {
    expect(worstText(t, { kind: "stall", worst: 1.7, times: 1 })).toBe("for 1.7 s");
    expect(worstText(t, { kind: "memory", worst: 96.6, times: 1 })).toBe("up to 97%");
    expect(worstText(t, { kind: "restart", worst: 14, times: 1 })).toBe("down for 14 s");
    expect(causeText(t, null)).toBe("");
    expect(culpritText(t, { cause: "ours", culprit: "backend" })).toBe("Backend program");
    expect(culpritText(t, { cause: "others", culprit: "backend" })).toBe("backend");
    expect(culpritText(t, { cause: "stolen", culprit: null })).toBe("");
    expect([routeText(t, "?"), routeText(t, "GET /x")]).toEqual(["(not assigned yet)", "GET /x"]);
  });

  it("breaks the line where nothing was recorded", () => {
    const x = (index: number) => index;
    const y = (value: number) => 10 - value;
    expect(linePath([1, 2, null, 3], x, y)).toBe("M0.0,9.0L1.0,8.0M3.0,7.0h0.01");
    expect(areaPath([1, 2, null, 3], x, y)).toBe("M0.0,10.0L0.0,9.0L1.0,8.0L1.0,10.0ZM3.0,10.0L3.0,7.0L3.0,10.0Z");
    expect([chartTop([], 1), chartTop([4.6, null], 1), chartTop([12], 2)]).toEqual([1, 5, 20]);
  });

  it("reads the address, and ignores what it does not know", () => {
    expect(viewFrom(new URLSearchParams("range=year&until=x&at=&seconds=-3"))).toEqual({ range: "day", until: null, at: null, seconds: 0 });
    const link = new URL(momentHref("2026-12-25T01:00:00+00:00", 93.2), "http://x");
    expect(link.pathname).toBe("/admin/server");
    expect(viewFrom(link.searchParams)).toEqual({
      range: "hour", until: "2026-12-25T01:31:33.200Z", at: "2026-12-25T01:00:00.000Z", seconds: 94,
    });
  });
});
