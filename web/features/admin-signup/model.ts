import type { TemplateVersion } from "@/features/plans/types";
import { latestTemplates } from "@/features/plans/latest-templates";
import type { InviteStatus, SignupMode, SignupPlanRef } from "./api";

/** 邀请码能带的套餐：每个模板只看最新版本，要是套餐（不是加包）而且开着。 */
export function sellablePlans(templates: readonly TemplateVersion[]): TemplateVersion[] {
  return latestTemplates(templates).filter((t) => t.kind === "plan" && t.enabled);
}

/** `<option>` 的值：模板号和版本拼在一起。 */
export const planKey = (plan: { template_id: string; version: number }) =>
  `${plan.template_id}:${plan.version}`;

export function parsePlanKey(key: string): { template_id: string; version: number } | null {
  const at = key.lastIndexOf(":");
  if (at < 1) return null;
  const version = Number.parseInt(key.slice(at + 1), 10);
  return Number.isInteger(version) && version > 0 ? { template_id: key.slice(0, at), version } : null;
}

/** 码（或试用套餐）带的套餐现在开不出来时给管理员看的话；开得出来就是 `null`。 */
export function planProblemText(plan: SignupPlanRef | null): string | null {
  switch (plan?.problem) {
    case undefined:
    case null:
    case "":
      return null;
    case "pricing_conflict":
      return "Prices changed after this plan was saved, so new sign-ups get an account but no plan. Under Plans and add-ons, open this plan, pick the current price version, review the rates and save it.";
    case "template_unavailable":
      return "This plan is switched off, so new sign-ups get an account but no plan. Switch it on under Plans and add-ons, or use another plan.";
    default:
      return "This plan cannot be opened right now, so new sign-ups get an account but no plan. Check it under Plans and add-ons.";
  }
}

/** 发给学生的注册链接：打开就自动填好邀请码。 */
export function inviteLink(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, "")}/register?code=${encodeURIComponent(code)}`;
}

export const MODES: readonly SignupMode[] = ["closed", "invite", "open"];

export const MODE_COPY: Record<SignupMode, { title: string; body: string }> = {
  closed: {
    title: "Closed",
    body: "Only you can create accounts, from the Student users page.",
  },
  invite: {
    title: "Invite code",
    body: "Students sign up themselves with an invite code. A code can open a plan for them right away.",
  },
  open: {
    title: "Open to everyone",
    body: "Anyone with the link can create an account. New accounts have no plan unless you pick a trial plan.",
  },
};

export const STATUS_TONE: Record<InviteStatus, "success" | "neutral" | "warning"> = {
  active: "success",
  used_up: "neutral",
  expired: "warning",
  revoked: "neutral",
};

export const STATUS_LABEL: Record<InviteStatus, string> = {
  active: "Valid",
  used_up: "Used up",
  expired: "Expired",
  revoked: "Invite revoked",
};

/** 建码时「有效期」下拉的几个常用档；`null` 是不过期。 */
export const EXPIRY_CHOICES: ReadonlyArray<{ days: number | null; label: string }> = [
  { days: null, label: "No expiry" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "1 year" },
];
