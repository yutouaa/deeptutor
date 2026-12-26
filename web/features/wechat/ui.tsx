"use client";

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { WechatBot } from "@/lib/wechat-api";
import {
  BUTTON_SIZE,
  HAIRLINE,
  META_TEXT,
  ROW_TEXT,
  ROW_TITLE,
  StatusLabel,
  type DotTone,
} from "@/components/ui/page-kit";
import { cn } from "@/shared/ui";
import { botStateText } from "./copy";

// 这些尺寸和状态点现在是全站自己页面共用的，写在 components/ui/page-kit.tsx；这里转出一份，微信这几个文件照旧引用。
export { BUTTON_SIZE, HAIRLINE, META_TEXT, ROW_TEXT, ROW_TITLE, StatusLabel };

/** 一个机器人现在卡在哪一步（学生页和管理员页用同一句话）。 */
export function BotStatus({ bot }: { bot: Pick<WechatBot, "role" | "state"> }) {
  const { t } = useTranslation();
  const tone: DotTone = bot.state === "active" ? "ok" : bot.state === "pending" ? "wait" : "bad";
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
