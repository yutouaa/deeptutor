"use client";

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { WechatBot } from "@/lib/wechat-api";
import { cn } from "@/shared/ui";
import { botStateText } from "./copy";

/*
 * 微信页面的样式全部沿用官方页面的写法，不另起一套：
 * - 字体不指定，一律继承应用的字体栈（和官方页面同一个）；
 * - 字号用官方设置页的那几档：14px（行标题）、13px（说明）、12.5px（按钮、状态）、12px（附注）；
 * - 颜色用官方的 CSS 变量；要半透明时用 color-mix（`bg-[var(--x)]/NN` 在这里不会生成样式，
 *   官方 components/settings/shared.tsx 里有一段注释专门说这个）；
 * - 分隔线、嵌套面板、输入框直接用官方 SettingRow / subPanelClass / inputClass 的同一组类。
 */

/** 按钮的尺寸和官方页面里的按钮一样（12.5px、中等字重、rounded-lg）；手机上高度不低于 44px。 */
export const BUTTON_SIZE = "min-h-11 rounded-lg px-3.5 text-[12.5px] sm:[@media(hover:hover)]:min-h-10";

/** 官方设置页里两行之间的细线（SettingRow 用的同一条）。 */
export const HAIRLINE = "border-t border-[color-mix(in_srgb,var(--border)_50%,transparent)]";

/** 行标题：官方 SettingRow 的标题。 */
export const ROW_TITLE = "text-[14px] font-medium text-[var(--foreground)]";
/** 行下面的说明：官方 SettingRow 的说明。 */
export const ROW_TEXT = "text-pretty text-[13px] leading-relaxed text-[var(--muted-foreground)]";
/** 更小的附注（最近一条消息、有效期等）。 */
export const META_TEXT = "text-pretty text-[12px] leading-5 text-[var(--muted-foreground)]";

type Tone = "ok" | "wait" | "bad" | "off";

/** 官方的状态点（SettingsStatusPanel）：h-2 w-2 的圆点加一句话；颜色之外还有文字，不靠颜色传达。 */
const DOT: Record<Tone, string> = {
  ok: "bg-emerald-500",
  wait: "bg-amber-500",
  bad: "bg-red-400",
  off: "bg-[var(--border)]",
};

export function StatusLabel({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--foreground)]">
      <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${DOT[tone]}`} />
      {children}
    </span>
  );
}

/** 一个机器人现在卡在哪一步（学生页和管理员页用同一句话）。 */
export function BotStatus({ bot }: { bot: Pick<WechatBot, "role" | "state"> }) {
  const { t } = useTranslation();
  const tone: Tone = bot.state === "active" ? "ok" : bot.state === "pending" ? "wait" : "bad";
  return <StatusLabel tone={tone}>{botStateText(t, bot)}</StatusLabel>;
}

/**
 * 一个连接的一行：名字和状态在左，按钮在右、和名字同一行（窄屏上按钮放到说明下面，
 * 和官方 `SettingRow` 在手机上的排法一样）。学生页里的学生自己和每位家长、管理员页里的每个
 * 连接都用它，所以长得一样。`below` 是要铺满整行宽度的内容（比如配对数字面板）。
 */
export function ConnectionRow({
  title,
  heading = false,
  status,
  actions,
  testId,
  children,
  below,
}: {
  title: string;
  /** 学生自己那一行的名字是小节标题，别的只是名字。 */
  heading?: boolean;
  status?: ReactNode;
  actions?: ReactNode;
  testId?: string;
  children?: ReactNode;
  below?: ReactNode;
}) {
  const Title = heading ? "h3" : "p";
  // 窄屏上一列从上往下：名字和说明、铺满的内容、按钮；宽屏上按钮挪到右上角和名字同一行，
  // 铺满的内容在下面一整行。DOM 的顺序就是读屏的顺序，所以按钮放在最后。
  return (
    <div
      data-testid={testId}
      className={cn("grid gap-y-1", actions ? "sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-6" : undefined)}
    >
      <div className={cn("min-w-0", actions ? "sm:col-start-1 sm:row-start-1" : undefined)}>
        {/* 宽屏上这一行和右边的按钮一样高，名字正好和按钮的字在同一条线上。
            状态会在后台刷新时变（等待配对 → 已连接），所以设成礼貌播报。 */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:-mb-2 sm:min-h-11 sm:[@media(hover:hover)]:min-h-10" aria-live="polite">
          <Title className={cn(ROW_TITLE, "break-all")}>{title}</Title>
          {status}
        </div>
        {children}
      </div>
      {below ? (
        <div className={cn("min-w-0", actions ? "sm:col-span-2 sm:row-start-2" : undefined)}>{below}</div>
      ) : null}
      {/* 窄屏上按钮高度 44px，比字大一圈：往下收一点，免得和下一条分隔线之间空太多。 */}
      {actions ? (
        <div className="-mb-2 flex flex-wrap items-center gap-2 sm:col-start-2 sm:row-start-1 sm:mb-0 sm:self-start">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
