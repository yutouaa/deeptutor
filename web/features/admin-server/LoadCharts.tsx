"use client";

import { useRef, useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { CHART_COLOR } from "@/features/admin-data/DailyBars";
import { useBoxWidth } from "@/features/admin-data/use-box-width";
import { intlLocale } from "@/features/student-shell/quota-copy";
import { META_TEXT } from "@/features/wechat/ui";
import { cn } from "@/shared/ui";
import type { LoadPoint, ServerLoad } from "./api";
import { areaPath, chartTop, clock, isRecorded, kindText, linePath, percent, secondsText, type Series } from "./model";

/** 官方「练习统计」图的第二个颜色。 */
const SECOND_COLOR = "#d08732";
const TOP = 8;
const LEFT = 44;
const RIGHT = 4;
/** 停顿超过一秒，人就感觉得到：图上画一条线。 */
const FELT = 1;

interface ChartLine {
  key: Series;
  label: string;
  color: string;
}

interface Chart {
  title: string;
  lines: readonly ChartLine[];
  /** 最高的那一下，画成线后面淡淡的一片。 */
  peak?: ChartLine;
  bars?: boolean;
  /** 纵轴至少到多少；百分数固定到 100。 */
  least: number;
  whole?: boolean;
  mark?: number;
}

const CHARTS: readonly Chart[] = [
  {
    title: "CPU",
    lines: [
      { key: "cpu", label: "Whole machine", color: CHART_COLOR },
      { key: "app_cpu", label: "This app", color: SECOND_COLOR },
    ],
    peak: { key: "cpu_peak", label: "Busiest 10 seconds", color: CHART_COLOR },
    least: 100,
  },
  {
    title: "Memory in use",
    lines: [
      { key: "memory", label: "Whole machine", color: CHART_COLOR },
      { key: "app_memory", label: "This app", color: SECOND_COLOR },
    ],
    least: 100,
  },
  {
    title: "Longest backend stall",
    lines: [{ key: "lag", label: "", color: CHART_COLOR }],
    bars: true,
    least: FELT,
    mark: FELT,
  },
  {
    title: "Questions being answered",
    lines: [{ key: "turns", label: "", color: CHART_COLOR }],
    bars: true,
    least: 2,
    whole: true,
  },
];

/** 图例和读数是同一行：色块、名字、选中那一刻的数。 */
function Reading({ line, value, faint }: { line: ChartLine; value: string; faint?: boolean }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1.5">
      {line.label ? (
        <>
          <span
            aria-hidden
            className={cn("shrink-0 rounded-full", faint ? "h-2 w-2.5 rounded-sm opacity-25" : "h-0.5 w-3")}
            style={{ background: line.color }}
          />
          {t(line.label)}
        </>
      ) : null}
      <span className="font-medium text-[var(--foreground)]">{value}</span>
    </span>
  );
}

/**
 * 四张小图共用一条时间轴：CPU、内存、后端停顿、同时在答的提问，同一刻上下对齐，一眼看出是谁先高起来的。
 * 鼠标移到、手指按着左右滑、或用左右方向键选时刻，四张图同时写出那一刻的数；点一下（或按回车）看那一刻的现场。
 * 选中的记的是时刻，不是第几格：图每 30 秒往前走，记第几格的话，选好的会自己变成别的时刻。
 * 没有记录的时间是断开的，不画成 0。
 */
export function LoadCharts({
  load,
  picked,
  onPick,
}: {
  load: ServerLoad;
  /** 点开的那一刻（毫秒）；空是没点开。 */
  picked: number | null;
  onPick: (point: LoadPoint) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = intlLocale(i18n.language);
  const [box, width] = useBoxWidth<HTMLDivElement>();
  const [hovered, setHovered] = useState<string | null>(null);
  const pressed = useRef(0);
  const { points } = load;
  const step = load.step_seconds * 1000;
  const start = points.length ? Date.parse(points[0].at) : 0;
  const slotOf = (time: number) => Math.floor((time - start) / step);

  const pinned = picked === null ? -1 : slotOf(picked);
  const inside = pinned >= 0 && pinned < points.length;
  const last = points.reduce((found, one, at) => (isRecorded(one) ? at : found), points.length - 1);
  const chosen = hovered === null ? -1 : points.findIndex((one) => one.at === hovered);
  const index = chosen >= 0 ? chosen : inside ? pinned : last;
  const point = points[index];

  // 电脑上画高一点，和旁边那一栏差不多高；手机上四张图要能在一屏里对着看。
  const plot = width < 560 ? 68 : 112;
  const right = width - RIGHT;
  const unit = (right - LEFT) / Math.max(1, points.length);
  const x = (at: number) => LEFT + (at + 0.5) * unit;
  const long = load.range === "week" || load.range === "month";
  const ends = [0, 1, 2, 3, 4].slice(0, width < 480 ? 4 : 5);
  const labels = ends.map((position) => Math.round((position / (ends.length - 1)) * (points.length - 1)));

  function indexAt(event: MouseEvent<SVGRectElement>): number {
    const area = event.currentTarget.getBoundingClientRect();
    const at = Math.floor(((event.clientX - area.left) / (area.width || 1)) * points.length);
    return Math.max(0, Math.min(points.length - 1, at));
  }

  const show = (chart: Chart, value: number | null | undefined) => {
    const read = value ?? null;
    if (chart.least === 100) return percent(read);
    if (chart.whole) return read === null ? "—" : String(read);
    return secondsText(t, read);
  };
  const from = clock(point.at, locale, long || load.range === "day" ? "day" : "second");
  const to = clock(Date.parse(point.at) + step, locale, load.range === "hour" ? "second" : "minute");

  return (
    <div
      ref={box}
      tabIndex={0}
      role="group"
      aria-label={t("Server charts. Use left and right arrows to pick a time, Enter to see what was going on.")}
      className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
      onBlur={() => setHovered(null)}
      onKeyDown={(event) => {
        const move = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        if (move) {
          event.preventDefault();
          setHovered(points[Math.max(0, Math.min(points.length - 1, index + move))].at);
        } else if (event.key === "Enter") {
          event.preventDefault();
          onPick(point);
        }
      }}
    >
      <p className={cn(META_TEXT, "min-h-5 tabular-nums")} aria-live="polite">
        {t("{{from}} to {{to}}", { from, to })}
        {isRecorded(point) ? "" : ` · ${t("nothing recorded")}`}
      </p>
      {CHARTS.map((chart, order) => {
        const all = [...chart.lines, ...(chart.peak ? [chart.peak] : [])];
        const top = chart.least === 100 ? 100 : chartTop(points.map((one) => one[chart.lines[0].key]), chart.least);
        const y = (value: number) => TOP + plot - (Math.min(value, top) / top) * plot;
        const final = order === CHARTS.length - 1;
        const height = TOP + plot + (final ? 22 : 4);
        const values = (key: Series) => points.map((one) => one[key]);
        return (
          <div key={chart.title} className="mt-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-[12px] leading-5 text-[var(--muted-foreground)]">
              <span className="text-[12.5px] font-medium text-[var(--foreground)]">{t(chart.title)}</span>
              <span className="flex flex-wrap gap-x-3 tabular-nums">
                {all.map((line) => (
                  <Reading key={line.key} line={line} value={show(chart, point[line.key])} faint={line === chart.peak} />
                ))}
              </span>
            </div>
            <svg
              role="img"
              aria-label={t("{{metric}} over time. Exact values are in the table below.", { metric: t(chart.title) })}
              viewBox={`0 0 ${width} ${height}`}
              className="block w-full cursor-pointer"
              // 要写在 svg 上：写在里面的 rect 上浏览器不认，手指左右一滑就被当成滚动页面。
              style={{ height, touchAction: "pan-y" }}
            >
              {[0, top].map((tick) => (
                <g key={tick}>
                  <line x1={LEFT} x2={right} y1={y(tick)} y2={y(tick)} stroke="var(--border)" />
                  <text x={LEFT - 6} y={y(tick) + 4} textAnchor="end" fontSize="11" fill="var(--muted-foreground)">
                    {chart.least === 100 ? percent(tick) : chart.whole ? tick : t("{{value}} s", { value: tick })}
                  </text>
                </g>
              ))}
              {chart.mark && top > chart.mark ? (
                <line x1={LEFT} x2={right} y1={y(chart.mark)} y2={y(chart.mark)} stroke="var(--muted-foreground)" strokeDasharray="2 4" />
              ) : null}
              {order === 0
                ? load.incidents.map((incident) => {
                    const at = slotOf(Date.parse(incident.started_at));
                    return at >= 0 && at < points.length ? (
                      <path key={incident.id} data-testid="incident-mark" d={`M${x(at) - 4},0h8l-4,6z`} fill="var(--destructive)">
                        <title>{kindText(t, incident)}</title>
                      </path>
                    ) : null;
                  })
                : null}
              <line x1={x(index)} x2={x(index)} y1={TOP} y2={TOP + plot} stroke="var(--muted-foreground)" strokeWidth={1} opacity={0.6} />
              {inside && index !== pinned ? (
                <line x1={x(pinned)} x2={x(pinned)} y1={TOP} y2={TOP + plot} stroke="var(--foreground)" strokeWidth={1} opacity={0.35} />
              ) : null}
              {chart.peak ? <path d={areaPath(values(chart.peak.key), x, y)} fill={chart.peak.color} opacity={0.2} /> : null}
              {chart.bars
                ? points.map((one, at) => {
                    const value = one[chart.lines[0].key];
                    if (typeof value !== "number") return null;
                    const tall = TOP + plot - y(value);
                    if (tall < 1) return null;
                    const wide = Math.max(1, unit > 4 ? unit - 1.5 : unit * 0.8);
                    const felt = chart.mark !== undefined && value >= chart.mark;
                    return (
                      <rect
                        key={one.at}
                        x={x(at) - wide / 2}
                        y={TOP + plot - tall}
                        width={wide}
                        height={tall}
                        rx={Math.min(1.5, wide / 2)}
                        fill={felt ? "var(--destructive)" : chart.lines[0].color}
                        opacity={at === index ? 1 : 0.75}
                      />
                    );
                  })
                : chart.lines.map((line) => (
                    <path
                      key={line.key}
                      d={linePath(values(line.key), x, y)}
                      fill="none"
                      stroke={line.color}
                      strokeWidth={1.75}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ))}
              {final
                ? labels.map((at, position) => (
                    <text
                      key={position}
                      x={position === 0 ? LEFT : position === labels.length - 1 ? right : x(at)}
                      y={height - 6}
                      textAnchor={position === 0 ? "start" : position === labels.length - 1 ? "end" : "middle"}
                      fontSize="11"
                      fill="var(--muted-foreground)"
                    >
                      {clock(points[at].at, locale, long ? "date" : "minute")}
                    </text>
                  ))
                : null}
              <rect
                data-testid="time-picker"
                x={LEFT}
                y={0}
                width={right - LEFT}
                height={height}
                fill="transparent"
                onPointerDown={(event) => setHovered(points[indexAt(event)].at)}
                onPointerMove={(event) => setHovered(points[indexAt(event)].at)}
                onPointerLeave={() => setHovered(null)}
                onPointerCancel={() => setHovered(null)}
                onPointerUp={(event) => {
                  pressed.current = indexAt(event);
                }}
                // 点一下才算（滑动页面时按住不算）；位置用抬手时的，点击事件的坐标被取整过，30 天的图上会偏一格。
                onClick={() => onPick(points[pressed.current])}
              />
            </svg>
          </div>
        );
      })}
    </div>
  );
}

const COLUMNS: readonly { key: Series; label: string; text: "percent" | "seconds" | "count" }[] = [
  { key: "cpu", label: "CPU", text: "percent" },
  { key: "cpu_peak", label: "Busiest 10 seconds", text: "percent" },
  { key: "app_cpu", label: "CPU of this app", text: "percent" },
  { key: "memory", label: "Memory in use", text: "percent" },
  { key: "app_memory", label: "Memory of this app", text: "percent" },
  { key: "lag", label: "Longest backend stall", text: "seconds" },
  { key: "turns", label: "Questions being answered", text: "count" },
];

/** 同一份数的表格，最近的在上面；没有记录的那些行不列。 */
export function LoadTable({ load }: { load: ServerLoad }) {
  const { t, i18n } = useTranslation();
  const locale = intlLocale(i18n.language);
  return (
    <div className="max-h-80 overflow-auto">
      <table className="w-full whitespace-nowrap text-right text-[12.5px] tabular-nums text-[var(--foreground)]">
        <caption className="sr-only">{t("Server numbers")}</caption>
        <thead className="sticky top-0 bg-[var(--card)] text-[var(--muted-foreground)]">
          <tr>
            <th scope="col" className="py-2 pr-4 text-left font-medium">{t("Time")}</th>
            {COLUMNS.map((column) => (
              <th key={column.key} scope="col" className="py-2 pl-4 font-medium">{t(column.label)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...load.points]
            .reverse()
            .filter(isRecorded)
            .map((point) => (
              <tr key={point.at} className="border-t border-[color-mix(in_srgb,var(--border)_50%,transparent)]">
                <th scope="row" className="py-2 pr-4 text-left font-normal">
                  {clock(point.at, locale, load.range === "hour" ? "full" : "day")}
                </th>
                {COLUMNS.map((column) => {
                  const value = point[column.key] ?? null;
                  return (
                    <td key={column.key} className="py-2 pl-4">
                      {column.text === "percent" ? percent(value) : column.text === "seconds" ? secondsText(t, value) : (value ?? "—")}
                    </td>
                  );
                })}
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}
