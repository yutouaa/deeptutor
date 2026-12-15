import i18next, { type TFunction } from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import {
  chartBars,
  chartSummary,
  lastAskedText,
  monthDay,
  monthDayOf,
  periodText,
  quotaView,
} from "@/features/parent-view/model";
import zh from "@/locales/zh/app.json";

// 家长页上的几句话和那张 14 天的图：日期按北京时间算，额度只说百分比，说的都是中文。

let t: TFunction;
const missing: string[] = [];

beforeAll(async () => {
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
  t = instance.getFixedT("zh") as TFunction;
});

describe("the last question", () => {
  // 2026-12-16 12:00 北京时间
  const generatedAt = "2026-12-16T04:00:00+00:00";

  it("says today and yesterday in Beijing time, not UTC", () => {
    // UTC 还是 12-15，北京已经是 12-16 00:30：算「今天」。
    expect(lastAskedText("2026-12-15T16:30:00+00:00", generatedAt, t)).toBe("今天 00:30");
    // UTC 是 12-15 15:59，北京 12-15 23:59：算「昨天」。
    expect(lastAskedText("2026-12-15T15:59:00+00:00", generatedAt, t)).toBe("昨天 23:59");
  });

  it("writes the date for anything older and says so when there was never a question", () => {
    expect(lastAskedText("2026-12-10T01:00:00+00:00", generatedAt, t)).toBe("12月10日 09:00");
    expect(lastAskedText(null, generatedAt, t)).toBe("还没有提问");
    expect(lastAskedText("not a date", generatedAt, t)).toBe("还没有提问");
  });
});

describe("dates", () => {
  it("formats a calendar day and an instant", () => {
    expect(monthDay("2026-12-03")).toBe("12月3日");
    expect(monthDay("")).toBe("");
    expect(monthDay("12/03")).toBe("");
    expect(monthDayOf("2026-12-20T16:30:00+00:00")).toBe("12月21日");
    expect(monthDayOf(null)).toBe("");
  });
});

describe("the 14-day chart", () => {
  const days = [0, 0, 3, 0, 1, 6, 0].map((questions, index) => ({
    date: `2026-12-${String(10 + index).padStart(2, "0")}`,
    questions,
  }));

  it("scales to the busiest day, keeps a one visible and gives zero days no bar", () => {
    const bars = chartBars(days);
    expect(bars.map((bar) => bar.heightPercent)).toEqual([0, 0, 50, 0, 17, 100, 0]);
    const lone = chartBars([
      { date: "2026-12-01", questions: 1 },
      { date: "2026-12-02", questions: 500 },
    ]);
    expect(lone[0].heightPercent).toBeGreaterThanOrEqual(6);
  });

  it("labels each bar with its day of the month and marks only the last as today", () => {
    const bars = chartBars(days);
    expect(bars.map((bar) => bar.dayLabel)).toEqual(["10", "11", "12", "13", "14", "15", "16"]);
    expect(bars.map((bar) => bar.isToday)).toEqual([false, false, false, false, false, false, true]);
  });

  it("copes with a window that has no questions at all", () => {
    const bars = chartBars(days.map((day) => ({ ...day, questions: 0 })));
    expect(bars.every((bar) => bar.heightPercent === 0)).toBe(true);
    expect(chartSummary(bars, t)).toBe("最近 7 天每天的提问次数：共 0 次，分布在 0 天里");
  });

  it("describes the whole chart in one sentence for a screen reader", () => {
    expect(chartSummary(chartBars(days), t)).toBe("最近 7 天每天的提问次数：共 10 次，分布在 3 天里");
  });
});

describe("the quota", () => {
  const base = {
    plan_name: "标准套餐",
    total_percent: 64,
    week_percent: 35,
    expires_at: "2027-01-15T16:00:00+00:00",
    reset_at: "2026-12-20T16:00:00+00:00",
  };

  it("is fine when there is plenty left, and lists only percentages and dates", () => {
    const view = quotaView({ state: "ok", ...base }, t);
    expect(view.tone).toBe("ok");
    expect(view.headline).toBe("额度还很充足。");
    expect(view.rows).toEqual([
      { title: "套餐", value: "标准套餐" },
      { title: "本周额度", value: "剩余 35%" },
      { title: "整个套餐", value: "剩余 64%" },
      { title: "周额度刷新日", value: "12月21日" },
      { title: "套餐有效期至", value: "1月16日" },
    ]);
  });

  it("warns when it is running low or an answer is still being settled", () => {
    expect(quotaView({ state: "tight", ...base }, t).tone).toBe("warn");
    expect(quotaView({ state: "held", ...base }, t).tone).toBe("warn");
  });

  it("stops with the refresh date when the week is used up", () => {
    const view = quotaView({ state: "week_exhausted", ...base }, t);
    expect(view.tone).toBe("stop");
    expect(view.headline).toBe("本周额度已用完，12月21日 刷新。");
    expect(quotaView({ state: "week_exhausted", ...base, reset_at: null }, t).headline).toBe("本周额度已用完。");
  });

  it("stops when the whole plan is used up or expired", () => {
    expect(quotaView({ state: "total_exhausted", ...base }, t)).toMatchObject({ tone: "stop", headline: "整个套餐的额度已经用完。" });
    expect(quotaView({ state: "expired", ...base }, t)).toMatchObject({ tone: "stop", headline: "套餐已到期。" });
  });

  it("says no plan when there is none, and leaves out what the server did not know", () => {
    expect(quotaView(null, t)).toMatchObject({ tone: "warn", headline: "还没有开通套餐。", rows: [] });
    expect(quotaView({ state: "none", ...base }, t).rows).toEqual([]);
    const partial = quotaView(
      { state: "ok", plan_name: null, total_percent: null, week_percent: null, expires_at: null, reset_at: null },
      t,
    );
    expect(partial.rows).toEqual([]);
  });

  it("never mentions points", () => {
    for (const state of ["ok", "tight", "week_exhausted", "total_exhausted", "expired", "none", "held"]) {
      const view = quotaView({ state, ...base }, t);
      expect(JSON.stringify(view)).not.toMatch(/点数|积分|元/);
    }
  });
});

describe("counts", () => {
  it("writes days and questions together", () => {
    expect(periodText({ days: 2, questions: 3 }, t)).toBe("2 天 · 3 次");
  });

  it("had a Chinese sentence for every key used above", () => {
    expect(missing).toEqual([]);
  });
});
