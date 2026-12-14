import type { TFunction } from "i18next";
import type { QuotaState, QuotaView } from "./quota";

/** The locale `Intl` should format dates in, from the i18n language tag. */
export function intlLocale(language: string | undefined): string {
  if (!language) return "en-US";
  if (language.startsWith("zh")) return language === "zh-tw" ? "zh-TW" : "zh-CN";
  return language;
}

// Intl.DateTimeFormat 创建一次要几十到上百微秒，而额度条在学生聊天里每次渲染都会走到这里，
// 流式输出时一秒几十次。同一种语言、同一组选项的格式器只造一个。
const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function dateFormatter(
  locale: string,
  kind: "date" | "reset",
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${kind}:${locale}`;
  let formatter = dateFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    dateFormatters.set(key, formatter);
  }
  return formatter;
}

export function formatQuotaDate(value: string | null, language: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return dateFormatter(intlLocale(language), "date", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

/**
 * When the weekly allowance comes back: weekday, date and time. A bare weekday
 * is ambiguous on the day it refills ("Sunday" on a Sunday), and before the
 * refill hour the student would still be refused.
 */
function formatResetMoment(value: string | null, language: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return dateFormatter(intlLocale(language), "reset", {
    weekday: "long",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

/** Short label for the state chip on the quota card. */
export function quotaBadge(state: QuotaState, t: TFunction): string {
  switch (state) {
    case "ok":
      return t("Plenty left");
    case "tight":
      return t("Running low");
    case "week_exhausted":
      return t("Weekly quota used up");
    case "total_exhausted":
      return t("Quota used up");
    case "expired":
      return t("Plan expired");
    case "none":
      return t("No plan");
    case "held":
      return t("Settling");
  }
}

/**
 * The sentence for a state in which the student cannot send, or null while
 * they can. Every "go and ask" case points to the administrator and nowhere
 * else: collecting payment and assigning plans happens offline.
 */
export function quotaMessage(
  view: QuotaView,
  t: TFunction,
  language: string | undefined,
): string | null {
  switch (view.state) {
    case "none":
      return t("No plan yet. Please contact the administrator to activate one.");
    case "expired":
      return t("Your plan has expired. Please contact the administrator to renew.");
    case "total_exhausted":
      return t("Your quota is used up. Please contact the administrator to renew.");
    case "week_exhausted": {
      const day = formatResetMoment(view.resetAt, language);
      return day
        ? t("This week's quota is used up. It comes back on {{day}}.", { day })
        : t("This week's quota is used up. Please contact the administrator.");
    }
    case "held":
      return view.stuck
        ? t("Some of your points are still being confirmed. If this lasts, please contact the administrator.")
        : t("Your last reply is still being settled. Try again in a moment.");
    case "ok":
    case "tight":
      return null;
  }
}
