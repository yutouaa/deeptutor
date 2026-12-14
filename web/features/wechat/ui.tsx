"use client";

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { WechatBot } from "@/lib/wechat-api";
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
export const BUTTON_SIZE = "min-h-11 rounded-lg px-3.5 text-[12.5px] sm:min-h-10";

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
