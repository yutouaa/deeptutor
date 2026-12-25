import type { TFunction } from "i18next";
import type { LoadIncident, LoadPoint, RangeKey } from "./api";

/* 「服务器」页的数怎么写成字、图的刻度、地址里记了什么。都是纯函数。 */

const HOUR = 3_600_000;

/** `length` 是这一段多少毫秒。 */
export const RANGES: readonly { value: RangeKey; label: string; length: number }[] = [
  { value: "hour", label: "1 hour", length: HOUR },
  { value: "day", label: "24 hours", length: 24 * HOUR },
  { value: "week", label: "7 days", length: 7 * 24 * HOUR },
  { value: "month", label: "30 days", length: 30 * 24 * HOUR },
];

export const lengthOf = (range: RangeKey) => RANGES.find((item) => item.value === range)?.length ?? HOUR;

const known = (value: string | null) => (value && Number.isFinite(Date.parse(value)) ? value : null);

export interface ServerView {
  range: RangeKey;
  /** 看到什么时候为止；空就是看到现在，页面会自己更新。 */
  until: string | null;
  /** 点开的那一刻，和从那一刻起多少秒里找最吃紧的。 */
  at: string | null;
  seconds: number;
}

export function viewFrom(params: Pick<URLSearchParams, "get">): ServerView {
  const range = RANGES.find((item) => item.value === params.get("range"))?.value ?? "day";
  const seconds = Number(params.get("seconds"));
  return {
    range,
    until: known(params.get("until")),
    at: known(params.get("at")),
    seconds: seconds > 0 && seconds <= 86_400 ? seconds : 0,
  };
}

/** 某一刻前后各半小时的走势，那一刻已经点开；`seconds` 是那件事持续了多久。 */
export function momentHref(at: string, seconds = 0): string {
  const start = new Date(at);
  const params = new URLSearchParams({
    range: "hour",
    until: new Date(start.getTime() + seconds * 1000 + HOUR / 2).toISOString(),
    at: start.toISOString(),
  });
  if (seconds > 0) params.set("seconds", String(Math.ceil(seconds)));
  return `/admin/server?${params}`;
}

/* ---------- 写成字 ---------- */

export const percent = (value: number | null) =>
  value === null ? "—" : `${value < 9.95 && value % 1 !== 0 ? value.toFixed(1) : Math.round(value)}%`;

/** 1.2 GB；不到 1 GB 的写成 MB。 */
export function size(bytes: number | null): string {
  if (bytes === null) return "—";
  const megabytes = bytes / 1024 ** 2;
  return megabytes < 1000 ? `${Math.round(megabytes)} MB` : `${(megabytes / 1024).toFixed(1)} GB`;
}

export function secondsText(t: TFunction, seconds: number | null): string {
  if (seconds === null) return "—";
  if (seconds < 0.995) return t("{{value}} s", { value: seconds < 0.005 ? 0 : seconds.toFixed(2) });
  if (seconds < 60) return t("{{value}} s", { value: Number(seconds.toFixed(1)) });
  if (seconds < 3600) {
    const whole = Math.round(seconds);
    return t("{{minutes}} min {{seconds}} s", { minutes: Math.floor(whole / 60), seconds: whole % 60 });
  }
  const minutes = Math.round(seconds / 60);
  return t("{{hours}} h {{minutes}} min", { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}

/** 时刻一律按北京时间写，和复制出来的现场、导出的表对得上。 */
export function clock(at: string | number, locale: string, parts: "minute" | "second" | "day" | "full"): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  const day = { month: "short", day: "numeric" } as const;
  const time = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
  return new Intl.DateTimeFormat(locale, {
    timeZone: "Asia/Shanghai",
    ...(parts === "minute" ? time : {}),
    ...(parts === "second" ? { ...time, second: "2-digit" } : {}),
    ...(parts === "day" ? { ...day, ...time } : {}),
    ...(parts === "full" ? { ...day, ...time, second: "2-digit" } : {}),
  }).format(date);
}

const KIND: Record<LoadIncident["kind"], string> = {
  stall: "Backend stalled",
  cpu: "CPU maxed out",
  memory: "Memory almost full",
  disk: "Disk almost full",
  restart: "Backend restarted",
};

const CAUSE: Record<NonNullable<LoadIncident["cause"]>, string> = {
  code_busy: "Our code was computing",
  code_waiting: "Our code was waiting for the disk, a lock or another service",
  native: "A library was computing; the line was not seen",
  gc: "Freeing memory",
  starved: "The backend was not given time to run: the machine was too busy, swapping, or paused by the cloud host",
  ours: "Mostly this app",
  others: "Mostly other programs",
  stolen: "Other machines on the same host took the CPU",
  clean: "Shut down normally and started again",
  killed: "Out of memory, killed by the system",
  crashed: "It ended without shutting down; the reason is not known",
};

export const kindText = (t: TFunction, incident: Pick<LoadIncident, "kind">) => t(KIND[incident.kind]);
export const causeText = (t: TFunction, cause: LoadIncident["cause"]) => (cause ? t(CAUSE[cause]) : "");

/** 有多严重：停了几秒、最高百分之几、断了多久。 */
export function worstText(t: TFunction, incident: Pick<LoadIncident, "kind" | "worst" | "times">): string {
  if (incident.kind === "restart") return t("down for {{time}}", { time: secondsText(t, incident.worst) });
  if (incident.kind !== "stall") return t("up to {{value}}", { value: percent(incident.worst) });
  const longest = secondsText(t, incident.worst);
  return incident.times > 1
    ? t("{{n}} times, {{time}} at the longest", { n: incident.times, time: longest })
    : t("for {{time}}", { time: longest });
}

const PROGRAM: Record<string, string> = {
  backend: "Backend program",
  web: "Web page program",
  supervisor: "Launcher",
  sandbox: "Code sandbox",
};

/** 自己的几个程序写成人话，别的程序照原来的名字。 */
export const programName = (t: TFunction, program: { name: string; ours: boolean }) =>
  program.ours && PROGRAM[program.name] ? t(PROGRAM[program.name]) : program.name;

/** 占得最多的程序（自己的写成人话），或停住的那一行代码。 */
export const culpritText = (t: TFunction, incident: Pick<LoadIncident, "cause" | "culprit">) =>
  incident.culprit ? programName(t, { name: incident.culprit, ours: incident.cause === "ours" }) : "";

/** 接口的样子；请求还没分到接口（卡在前面的检查里）时后端给的是「?」。 */
export const routeText = (t: TFunction, route: string) =>
  route.endsWith("?") ? `${route.slice(0, -1).trim()} ${t("(not assigned yet)")}`.trim() : route;

/* ---------- 图 ---------- */

export type Series = Exclude<keyof LoadPoint, "at">;

/** 这一格有没有记录；没有记录和 0 是两回事。 */
export const isRecorded = (point: LoadPoint) => typeof point.cpu === "number" || typeof point.lag === "number";

/** 纵轴顶到哪儿：1、2、5 乘十的几次方里，不小于最大值也不小于 `least` 的那个。 */
export function chartTop(values: readonly (number | null | undefined)[], least: number): number {
  const most = Math.max(least, ...values.map((value) => value ?? 0));
  const unit = 10 ** Math.floor(Math.log10(most));
  return ([1, 2, 5].find((step) => step * unit >= most * (1 - 1e-9)) ?? 10) * unit;
}

/** 折线：没有记录的地方断开，单独一个点画成一个小圆点（靠圆头的线帽）。 */
export function linePath(
  values: readonly (number | null | undefined)[],
  x: (index: number) => number,
  y: (value: number) => number,
): string {
  let path = "";
  let open = false;
  values.forEach((value, index) => {
    if (value === null || value === undefined) {
      open = false;
      return;
    }
    const alone = !open && (values[index + 1] ?? null) === null;
    path += `${open ? "L" : "M"}${x(index).toFixed(1)},${y(value).toFixed(1)}${alone ? "h0.01" : ""}`;
    open = true;
  });
  return path;
}

/** 折线下面到底边的那一片，同样在没有记录的地方断开。 */
export function areaPath(
  values: readonly (number | null | undefined)[],
  x: (index: number) => number,
  y: (value: number) => number,
): string {
  const base = y(0).toFixed(1);
  let path = "";
  let start = -1;
  for (let index = 0; index <= values.length; index += 1) {
    const value = values[index] ?? null;
    if (value !== null) {
      if (start < 0) {
        start = index;
        path += `M${x(index).toFixed(1)},${base}`;
      }
      path += `L${x(index).toFixed(1)},${y(value).toFixed(1)}`;
    } else if (start >= 0) {
      path += `L${x(index - 1).toFixed(1)},${base}Z`;
      start = -1;
    }
  }
  return path;
}
