"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { intlLocale } from "@/features/student-shell/quota-copy";
import { META_TEXT } from "@/features/wechat/ui";
import { axisTop, metricText, type MetricKind } from "./model";

/** 官方「练习统计」图的第一个颜色；每次只画一项，所以只用这一个。 */
export const CHART_COLOR = "#4f70d9";

const TOP = 14;
const BASE = 150;
const HEIGHT = 178;

export interface DayValue {
  date: string;
  /** 空表示这一天的数不知道，图上画问号，不当成 0。 */
  value: number | null;
}

export function dayLabel(date: string, locale: string, weekday = false): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    ...(weekday ? { weekday: "short" } : {}),
  });
}

/** 上面两个角是圆的、底边贴着横轴的一根柱子。 */
function barPath(x: number, y: number, width: number): string {
  const height = BASE - y;
  const radius = Math.min(4, width / 2, height);
  return `M${x},${BASE}V${y + radius}Q${x},${y} ${x + radius},${y}H${x + width - radius}Q${x + width},${y} ${x + width},${y + radius}V${BASE}Z`;
}

/**
 * 每天一根柱子。鼠标移到、手指点到，或用左右方向键选中哪一天，上面一行写出那天的数；
 * 默认是今天。只有一项数据，所以没有图例。
 */
export function DailyBars({ days, kind, label }: { days: readonly DayValue[]; kind: MetricKind; label: string }) {
  const { t, i18n } = useTranslation();
  const locale = intlLocale(i18n.language);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    const node = box.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => setWidth(Math.max(240, entries[0].contentRect.width)));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const found = picked ? days.findIndex((day) => day.date === picked) : -1;
  const index = found < 0 ? days.length - 1 : found;
  const text = (value: number | null) => metricText(kind, value, locale, t("Unknown cost"));

  const top = axisTop(Math.max(0, ...days.map((day) => day.value ?? 0)), kind);
  const ticks = kind !== "money" && top % 2 ? [0, top] : [0, top / 2, top];
  // 刻度最长的那个有多宽，左边就留多宽。
  const left = Math.max(...ticks.map((tick) => [...text(tick)].reduce((sum, c) => sum + (c > "ÿ" ? 11 : 6.5), 0))) + 10;
  const right = width - 2;
  const unit = (right - left) / days.length;
  const barWidth = Math.min(24, Math.max(1.5, unit > 6 ? unit * 0.68 : unit - 1.5));
  const middle = (i: number) => left + (i + 0.5) * unit;
  const y = (value: number) => BASE - (value / top) * (BASE - TOP);
  const labelled = [...new Set([0, Math.floor((days.length - 1) / 2), days.length - 1])];

  function pickAt(event: PointerEvent<SVGRectElement>) {
    const area = event.currentTarget.getBoundingClientRect();
    const at = Math.floor(((event.clientX - area.left) / (area.width || 1)) * days.length);
    setPicked(days[Math.max(0, Math.min(days.length - 1, at))].date);
  }

  return (
    <div ref={box}>
      <div className="mb-1 flex min-h-6 items-baseline justify-between gap-3" aria-live="polite">
        <span className={META_TEXT}>{dayLabel(days[index].date, locale, true)}</span>
        <span className="text-[13px] font-medium tabular-nums text-[var(--foreground)]">
          {label} {text(days[index].value)}
        </span>
      </div>
      <div
        tabIndex={0}
        role="group"
        aria-label={t("Daily chart. Use left and right arrows to inspect dates.")}
        className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        onKeyDown={(event) => {
          const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
          if (!step) return;
          event.preventDefault();
          setPicked(days[Math.max(0, Math.min(days.length - 1, index + step))].date);
        }}
      >
        <svg
          role="img"
          aria-label={t("{{metric}} by day. Exact values are available in the daily data table.", { metric: label })}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          className="block w-full"
          style={{ height: HEIGHT }}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={left} x2={right} y1={y(tick)} y2={y(tick)} stroke="var(--border)" />
              <text x={left - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill="var(--muted-foreground)">
                {text(tick)}
              </text>
            </g>
          ))}
          {days.map((day, i) =>
            day.value === null ? (
              <text key={day.date} x={middle(i)} y={BASE - 5} textAnchor="middle" fontSize="11" fill="var(--muted-foreground)">
                ?
              </text>
            ) : day.value > 0 ? (
              <path
                key={day.date}
                data-testid="day-bar"
                d={barPath(middle(i) - barWidth / 2, Math.min(y(day.value), BASE - 1.5), barWidth)}
                fill={CHART_COLOR}
                opacity={i === index ? 1 : 0.62}
              />
            ) : null,
          )}
          {labelled.map((i) => (
            <text
              key={i}
              x={i === 0 ? left : i === days.length - 1 ? right : middle(i)}
              y={HEIGHT - 8}
              textAnchor={i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"}
              fontSize="11"
              fill="var(--muted-foreground)"
            >
              {dayLabel(days[i].date, locale)}
            </text>
          ))}
          {/* 整张图都能点、能滑：90 天在手机上一天只有三四个像素宽，点不准，按着左右滑来找。
              手指按下后浏览器一直把事件发给按下的那个元素，所以只放一块，自己算在哪一天。 */}
          <rect
            data-testid="day-picker"
            x={left}
            y={0}
            width={right - left}
            height={HEIGHT}
            fill="transparent"
            style={{ touchAction: "pan-y" }}
            onPointerDown={pickAt}
            onPointerMove={pickAt}
          />
        </svg>
      </div>
    </div>
  );
}
