import type { TFunction } from "i18next";
import { intlLocale } from "@/features/student-shell/quota-copy";
import type { WechatBot } from "@/lib/wechat-api";

/**
 * 服务端给的是稳定的短码（见 `deeptutor/api/routers/wechat.py`、
 * `deeptutor/services/wechat/binding.py`），界面在这里把它们写成人话。
 * 学生页和管理员页共用，所以句子不针对其中一方。
 */
export function wechatProblemText(t: TFunction, code: string): string {
  switch (code) {
    case "disabled":
      return t("WeChat connections are turned off right now.");
    case "not_student":
      return t("Only student accounts can connect WeChat.");
    case "slot_taken":
      return t("This connection already exists. Disconnect it first.");
    case "guardian_required":
      return t("Please tick the box about your parent or guardian first.");
    case "too_many":
      return t("Too many attempts. Please try again in an hour.");
    case "owner_in_use":
      return t(
        "This WeChat account is already used for another connection here. Use a different WeChat account.",
      );
    case "bad_public_url":
      return t(
        "The address must look like https://study.example.com: http or https, the host, and nothing after it.",
      );
    case "wechat_unreachable":
      return t("Could not reach WeChat. Please try again in a moment.");
    case "network":
      return t("Could not reach the server. Check your connection and try again.");
    case "unknown_replace":
    case "unknown_bot":
      return t("That connection no longer exists. Refresh the page.");
    case "storage":
      return t(
        "The server could not read or save the WeChat connections. Please tell your administrator.",
      );
    default:
      return t("Something went wrong. Please try again.");
  }
}

export function formatWhen(value: string | null | undefined, language: string | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(intlLocale(language), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

/** 状态标签上的字：一眼看出机器人卡在哪一步（学生页和管理员页用同一句）。 */
export function botStateText(t: TFunction, bot: Pick<WechatBot, "role" | "state">): string {
  if (bot.state === "needs_rescan") return t("Needs a new scan");
  if (bot.state === "pending") {
    return bot.role === "student" ? t("Waiting to pair") : t("Waiting for the parent to agree");
  }
  return t("Connected");
}

/**
 * 服务端用 `qrcode` 库画的二维码是一段只含路径的 SVG。这里再确认一遍它真的只是图：
 * 带脚本、事件属性或外链的一律不画，页面改显示链接。
 */
export function safeQrSvg(svg: string | null | undefined): string {
  const text = (svg ?? "").trim();
  if (!text) return "";
  if (!/^(<\?xml[^>]*\?>\s*)?<svg[\s>]/i.test(text)) return "";
  if (/<script|<foreignObject|<iframe|<image|<a[\s>]|\son[a-z]+\s*=|javascript:/i.test(text)) return "";
  return text;
}
