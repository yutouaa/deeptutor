"use client";

import { CircleCheck, Clock, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { WechatBot } from "@/lib/wechat-api";
import { StatusChip } from "@/shared/ui";
import { botStateText } from "./copy";

/**
 * 机器人当前状态的小标签，学生页和管理员页共用：
 * 文字加图标，不单靠颜色分辨「已连接」和「还差一步」。
 */
export function BotStatusChip({ bot }: { bot: Pick<WechatBot, "role" | "state"> }) {
  const { t } = useTranslation();
  const Icon = bot.state === "active" ? CircleCheck : bot.state === "needs_rescan" ? TriangleAlert : Clock;
  return (
    <StatusChip
      tone={bot.state === "active" ? "success" : "warning"}
      icon={<Icon aria-hidden className="h-3 w-3" />}
    >
      {botStateText(t, bot)}
    </StatusChip>
  );
}
