import type { TFunction, i18n as I18n } from "i18next";

import { ensureLanguage } from "@/i18n/core";

/** The beta is for Chinese-speaking classes, so this is the language a student reads. */
export const STUDENT_INVITE_LANGUAGE = "zh" as const;

export interface StudentInvite {
  url: string;
  username: string;
  password: string;
}

/** Where a student signs in on this deployment. */
export function studentSignInUrl(origin: string): string {
  return `${origin.replace(/\/+$/, "")}/login`;
}

/** The plan screen with this student already chosen, for the step after creating the account. */
export function studentPlanPath(userId: string): string {
  return `/admin/plans?account=${encodeURIComponent(userId)}`;
}

/**
 * A translator for the message in the student's language, whatever language the
 * administrator's own screen is in: the text is for the student, not for the
 * person pasting it. If that language cannot be loaded, the administrator's
 * language is better than no message.
 */
export async function studentInviteTranslator(i18n: Pick<I18n, "getFixedT" | "t">): Promise<TFunction> {
  try {
    await ensureLanguage(STUDENT_INVITE_LANGUAGE);
    return i18n.getFixedT(STUDENT_INVITE_LANGUAGE) as TFunction;
  } catch {
    return i18n.t as TFunction;
  }
}

/**
 * The message an administrator pastes to a new student: where to sign in, who
 * to sign in as, and what happens first. The administrator collects payment and
 * hands out accounts by hand in the paid beta, so this is the whole onboarding.
 */
export function studentInviteMessage({ url, username, password }: StudentInvite, t: TFunction): string {
  return [
    t("Here is your DeepTutor study account."),
    t("Sign in at: {{url}}", { url }),
    t("Username: {{username}}", { username }),
    t("Initial password: {{password}}", { password }),
    t("You will be asked to set a new password the first time you sign in."),
    t("Then take a photo of a problem and send it to start asking."),
  ].join("\n");
}

/**
 * The message after an administrator resets a password: the same address and
 * username as the invite, the temporary password, and what happens at sign-in.
 */
export function studentResetMessage({ url, username, password }: StudentInvite, t: TFunction): string {
  return [
    t("Your DeepTutor password has been reset."),
    t("Sign in at: {{url}}", { url }),
    t("Username: {{username}}", { username }),
    t("Temporary password: {{password}}", { password }),
    t("You will be asked to set a new password when you sign in."),
  ].join("\n");
}
