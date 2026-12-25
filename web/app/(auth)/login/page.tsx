"use client";

import { Suspense, useCallback, useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import Wordmark from "@/components/brand/Wordmark";
import { adoptStudentLanguage } from "@/features/student-shell/language";
import {
  login,
  fetchAuthStatus,
  fetchSignupMode,
  checkIsFirstUser,
  type LoginResult,
  type SignupMode,
} from "@/lib/auth";
import { shellProfileForStatus } from "@/lib/shell-profile";
import {
  inheritLoginHash,
  normalizeInternalReturnPath,
} from "@/shared/auth/return-url";
import { cn } from "@/shared/ui";

function LoginPageContent() {
  const { t } = useTranslation();
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = normalizeInternalReturnPath(searchParams.get("next"));
  const resolvedNext = useCallback(
    () =>
      inheritLoginHash(
        next,
        typeof window === "undefined" ? "" : window.location.hash,
      ),
    [next],
  );

  const registered = searchParams.get("registered") === "1";
  const firstAdmin = searchParams.get("first_admin") === "1";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  // `attempt` tells two refusals with the same words apart.
  const [error, setError] = useState<{ text: string; attempt: number } | null>(null);
  const [loading, setLoading] = useState(false);
  // null until the server has said: guessing "closed" showed every visitor the wrong line first.
  const [signupMode, setSignupMode] = useState<SignupMode | null>(null);

  function readableLoginError(result: LoginResult) {
    const message = result.error;
    const value = (message ?? "").toLowerCase();
    // Locked after too many wrong passwords: say how long to wait, in the page's language.
    if (result.status === 429) {
      // No Retry-After (a proxy dropped it): assume the full ten-minute lock.
      const minutes = Math.max(1, Math.ceil((result.retryAfterSeconds ?? 600) / 60));
      return t("Too many failed sign-in attempts. Try again in {{minutes}} min.", { minutes });
    }
    // An admin switched this account off. Other 403s (private-origin policy) keep the server's words.
    if (result.status === 403 && value.includes("disabled")) {
      return t("This account has been disabled. Please contact the administrator.");
    }
    if (value.includes("reach") || value.includes("network") || value.includes("connect")) return t("Network error. Check your connection and try again.");
    if (value.includes("invalid") || value.includes("credential") || value.includes("password") || value.includes("not found") || value.includes("unauthorized") || value === "401") return t("Login failed");
    return message ?? t("Login failed");
  }

  useEffect(() => {
    // If already authenticated, skip login
    fetchAuthStatus().then((status) => {
      if (status?.authenticated) {
        router.replace(resolvedNext());
        return;
      }
      // No users registered yet — send straight to the registration page
      checkIsFirstUser().then((first) => {
        if (first) router.replace("/register");
      });
    });
    void fetchSignupMode().then(setSignupMode);
  }, [router, resolvedNext]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);

    const result = await login(username, password);

    if (result.ok) {
      // The next page is drawn for whoever just signed in, so find out who that
      // is first: a student must never see the full app for a frame, and their
      // password form is the account page, not the profile page.
      const student = shellProfileForStatus(await fetchAuthStatus()) === "student";
      if (student) await adoptStudentLanguage();
      // A password an admin assigned is temporary by definition — send the
      // owner straight to the form rather than letting them settle in with it.
      router.replace(
        result.mustChangePassword
          ? student
            ? "/account?change=1"
            : "/profile?change=1"
          : resolvedNext(),
      );
    } else {
      const text = readableLoginError(result);
      setError((previous) => ({ text, attempt: (previous?.attempt ?? 0) + 1 }));
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-[480px]">
      {/* Logo / Title */}
      <div className="text-center mb-8">
        <h1 className="flex justify-center">
          <Wordmark height={32} priority />
        </h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          {t("Sign in to your account")}
        </p>
      </div>

      {/* Registered success notice */}
      {registered && (
        <div className="mb-4 rounded-lg border border-green-500/30 bg-green-500/10 px-4 py-3 text-sm text-green-600 dark:text-green-400">
          {firstAdmin ? t("First administrator created successfully. Sign in to continue.") : t("Account created! Sign in to continue.")}
        </div>
      )}

      {/* Card */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl shadow-sm px-8 py-8">
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Email or username */}
          <div>
            <label
              htmlFor="username"
              className="block text-sm font-medium text-[var(--foreground)] mb-1.5"
            >
              {t("Email or username")}
            </label>
            <input
              id="username"
              name="username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--border)]
                         bg-[var(--background)] text-[var(--foreground)]
                         placeholder:text-[var(--muted-foreground)]
                         focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent
                         transition-shadow text-sm"
            />
          </div>

          {/* Password */}
          <div>
            <label
              htmlFor="password"
              className="block text-sm font-medium text-[var(--foreground)] mb-1.5"
            >
              {t("Password")}
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--border)]
                         bg-[var(--background)] text-[var(--foreground)]
                         placeholder:text-[var(--muted-foreground)]
                         focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent
                         transition-shadow text-sm"
            />
          </div>

          {/* Error message. While another try is on its way it only turns invisible, so the
              button stays under the finger; the key makes a repeated refusal be announced again. */}
          {error && (
            <p
              key={error.attempt}
              role="alert"
              aria-hidden={loading || undefined}
              className={cn(
                "dt-detail-in rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 transition-opacity dark:text-red-300",
                loading && "opacity-0",
              )}
            >
              {error.text}
            </p>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-lg font-medium text-sm
                       bg-[var(--primary)] text-[var(--primary-foreground)]
                       hover:opacity-90 active:opacity-80
                       disabled:opacity-50 disabled:cursor-not-allowed
                       transition-opacity"
          >
            {loading ? t("Signing in…") : t("Sign in")}
          </button>
        </form>
      </div>

      {/* Accounts are handed out by the administrator unless they switched on
          student sign-up; the first-administrator setup redirects on its own above.
          Two lines are reserved, so the form does not move when the answer arrives. */}
      <div className="mt-6 min-h-10 text-center text-sm text-[var(--muted-foreground)]">
        {signupMode === null ? null : signupMode === "closed" ? (
          <p className="dt-detail-in">
            {t("Accounts are created by your administrator. Ask them for an account, or to reset a forgotten password.")}
          </p>
        ) : (
          <p className="dt-detail-in">
            {t("No account yet?")}{" "}
            <Link href="/register" className="font-medium text-[var(--primary)] hover:underline">
              {t("Create account")}
            </Link>
          </p>
        )}
      </div>

      <p className="mt-3 text-center text-xs text-[var(--muted-foreground)]">
        {t("DeepTutor · Agent-Native Learning")}
      </p>
    </div>
  );
}

export default function LoginPage() {
  const { t } = useTranslation();
  return (
    <Suspense
      fallback={
        <div className="w-full max-w-[480px] text-center text-sm text-[var(--muted-foreground)]">
          {t("Loading sign in...")}
        </div>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
