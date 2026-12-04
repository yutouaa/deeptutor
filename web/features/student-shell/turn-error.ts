import type { TFunction } from "i18next";

/** The error event a failed turn ends with (the parts this file reads). */
export interface TurnErrorEvent {
  content?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface StudentTurnError {
  /** What the student reads. */
  message: string;
  /** A short code the student can quote to the administrator; empty when there is none. */
  code: string;
}

/**
 * Plan failures whose server text is already written for a student. It is
 * shown as it is; every other server text is an internal sentence in
 * English ("Normal and add-on points cannot reserve this request").
 */
const STUDENT_READY_CODES = new Set(["image_limit"]);

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * The sentence a student sees when a turn ends in an error, and the code they
 * can read out to the administrator. Where to turn is always the
 * administrator: payment and plans are handled offline.
 */
export function studentTurnError(
  event: TurnErrorEvent | undefined | null,
  t: TFunction,
): StudentTurnError {
  const metadata = event?.metadata ?? {};
  const planCode = text(metadata.plan_error_code);
  const code = planCode || text(metadata.error_code);

  if (planCode) {
    if (STUDENT_READY_CODES.has(planCode) && text(event?.content)) {
      return { message: text(event?.content), code: "" };
    }
    switch (planCode) {
      case "admission_insufficient":
        return {
          message: t(
            "Your remaining quota is not enough for this question. Please contact the administrator to top up.",
          ),
          code,
        };
      case "plan_missing":
        return {
          message: t("No plan yet. Please contact the administrator to activate one."),
          code,
        };
      case "plan_expired":
        return {
          message: t("Your plan has expired. Please contact the administrator to renew."),
          code,
        };
      default:
        return {
          message: t("Your study plan can't answer right now. Please contact the administrator."),
          code,
        };
    }
  }

  if (metadata.retryable === true) {
    return { message: t("That didn't go through. Please try again in a moment."), code };
  }
  return {
    message: t(
      "No answer this time. Please try again, and contact the administrator if it keeps happening.",
    ),
    code,
  };
}
