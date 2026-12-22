import type { TFunction } from "i18next";
import type { SignupMode, SignupResult } from "@/lib/auth";

/**
 * The checks the server makes on a new account (`RegisterRequest` and
 * `_checked_new_password` in `auth.py`), run in the browser first so a typo is
 * named in the student's words instead of coming back as a generic failure.
 * The server stays the authority: these only spare a round trip.
 */
const EMAIL = /^[\p{L}\p{N}_.+-]+@[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)+$/u;
const EMAIL_MAX_LENGTH = 254;
const PLAIN_NAME = /^[A-Za-z0-9_\-.]{3,64}$/;
const CHINESE_NAME = /^[一-鿿]{2,64}$/;
/** bcrypt only reads the first 72 bytes, so the server refuses longer passwords. */
const PASSWORD_MAX_BYTES = 72;
const PASSWORD_MIN_LENGTH = 8;

export interface SignupInput {
  username: string;
  password: string;
  confirmPassword: string;
  inviteCode: string;
  mode: SignupMode;
}

/** The first thing wrong with the form as an English key for `t`, or `null` when it can be sent. */
export function signupInputProblem(input: SignupInput): string | null {
  const username = input.username.trim();
  const isEmail = username.length <= EMAIL_MAX_LENGTH && EMAIL.test(username);
  if (!isEmail && !PLAIN_NAME.test(username) && !CHINESE_NAME.test(username)) {
    return "Use 3 to 64 letters, digits or _ - . (or 2 to 64 Chinese characters) for the username";
  }
  if (input.password.length < PASSWORD_MIN_LENGTH) return "Password must be at least 8 characters";
  if (new TextEncoder().encode(input.password).length > PASSWORD_MAX_BYTES) {
    return "Password is too long (at most 24 Chinese characters or 72 bytes)";
  }
  if (input.password !== input.confirmPassword) return "Passwords do not match";
  if (input.mode === "invite" && !input.inviteCode.trim()) return "Enter your invite code";
  return null;
}

/** What to tell the student about a refused signup, in the page's language. */
export function signupErrorText(t: TFunction, result: SignupResult): string {
  switch (result.code) {
    case "invite_required":
      return t("Enter your invite code");
    case "invite_invalid":
      return t("This invite code is not valid. Check it and try again.");
    case "invite_expired":
      return t("This invite code has expired. Ask for a new one.");
    case "invite_used_up":
      return t("This invite code has been used up. Ask for a new one.");
    case "username_taken":
      return t("Account already exists");
    case "signup_closed":
      return t("Sign-up is closed. Ask your administrator for an account.");
    case "daily_limit":
      return t("Today's sign-up limit has been reached. Please try again tomorrow.");
    case "signup_throttled": {
      // No Retry-After (a proxy dropped it): assume the full ten-minute lock.
      const minutes = Math.max(1, Math.ceil((result.retryAfterSeconds ?? 600) / 60));
      return t("Too many wrong invite codes. Try again in {{minutes}} min.", { minutes });
    }
    case "invalid_input":
      return t("Check the username and password and try again.");
    default:
      break;
  }
  const message = (result.error ?? "").toLowerCase();
  if (message.includes("reach") || message.includes("network") || message.includes("connect")) {
    return t("Network error. Check your connection and try again.");
  }
  return t("Registration failed");
}
