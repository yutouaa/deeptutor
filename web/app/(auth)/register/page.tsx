"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import Wordmark from "@/components/brand/Wordmark";
import { StudentSignupForm } from "@/features/student-shell/SignupForm";
import { Skeleton } from "@/shared/ui";
import {
  register,
  checkIsFirstUser,
  fetchAuthStatus,
  fetchSignupMode,
  type SignupMode,
} from "@/lib/auth";

export default function RegisterPage() {
  const { t } = useTranslation();
  const router = useRouter();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [isFirst, setIsFirst] = useState(false);
  const [checkingFirst, setCheckingFirst] = useState(true);
  // 管理员在后台打开了自助注册时，这里给学生一张注册表单；没打开就只剩一句说明。
  const [signupMode, setSignupMode] = useState<SignupMode>("closed");
  // 邀请链接 /register?code=… 带来的码。
  const [linkedCode, setLinkedCode] = useState("");

  function readableRegistrationError(message: string | undefined) {
    const value = (message ?? "").toLowerCase();
    if (value.includes("already") || value.includes("exist") || value.includes("duplicate")) return t("Account already exists");
    if (value.includes("reach") || value.includes("network") || value.includes("connect")) return t("Network error. Check your connection and try again.");
    return message ?? t("Registration failed");
  }

  useEffect(() => {
    // Redirect if already logged in
    fetchAuthStatus().then((status) => {
      if (status?.authenticated) router.replace("/");
    });

    // Check if this will be the first (admin) user, and whether students may sign up themselves
    Promise.all([checkIsFirstUser(), fetchSignupMode()]).then(([first, mode]) => {
      setIsFirst(first);
      setSignupMode(mode);
      setLinkedCode(new URLSearchParams(window.location.search).get("code") ?? "");
      setCheckingFirst(false);
    });
  }, [router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (password !== confirmPassword) {
      setError(t("Passwords do not match"));
      return;
    }

    setLoading(true);
    const result = await register(username, password);

    if (result.ok) {
      router.replace(`/login?registered=1${result.is_first_user ? "&first_admin=1" : ""}`);
    } else {
      setError(readableRegistrationError(result.error));
      setLoading(false);
    }
  }

  return (
    // On phones the page is as tall as the screen (less the layout's padding), so it
    // starts at the top: the logo stays where it is when the form replaces the placeholder.
    <div className="min-h-[calc(100dvh-5rem)] w-full max-w-[480px] sm:min-h-0">
      {/* Logo / Title */}
      <div className="text-center mb-8">
        <h1 className="flex justify-center">
          <Wordmark height={32} priority />
        </h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          {t("Create your account")}
        </p>
      </div>

      {/* Shaped like the sign-up form: its card and the notice under it. */}
      {checkingFirst ? (
        <div role="status" aria-label={t("Loading…")} className="space-y-4">
          <Skeleton className="h-[26rem] rounded-2xl" />
          <Skeleton className="h-56 rounded-2xl" />
        </div>
      ) : (
      <div className="dt-detail-in">
      {/* First-user notice */}
      {isFirst && (
        <div className="mb-4 rounded-lg border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-sm text-blue-600 dark:text-blue-400">
          <strong>{t("First user:")}</strong>{" "}
          {t(
            "You will be granted admin privileges and can manage other users from the admin dashboard.",
          )}
        </div>
      )}

      {/* After the first administrator, sign-up is the student form when the
          administrator switched it on. Otherwise the server refuses sign-ups, so a
          form would only ever end in an error and the page says who to ask. */}
      {!isFirst && signupMode !== "closed" && (
        <StudentSignupForm mode={signupMode} initialInviteCode={linkedCode} />
      )}
      {!isFirst && signupMode === "closed" && (
        <div className="mb-4 rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-sm text-[var(--muted-foreground)]">
          {t("Accounts are created by your administrator. Ask them for an account, or to reset a forgotten password.")}
        </div>
      )}

      {/* Card */}
      {isFirst && (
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
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--border)]
                         bg-[var(--background)] text-[var(--foreground)]
                         placeholder:text-[var(--muted-foreground)]
                         focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent
                         transition-shadow text-sm"
              placeholder="you@example.com"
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
              type="password"
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--border)]
                         bg-[var(--background)] text-[var(--foreground)]
                         placeholder:text-[var(--muted-foreground)]
                         focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent
                         transition-shadow text-sm"
              placeholder="••••••••"
            />
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              {t("At least 8 characters")}
            </p>
          </div>

          {/* Confirm Password */}
          <div>
            <label
              htmlFor="confirmPassword"
              className="block text-sm font-medium text-[var(--foreground)] mb-1.5"
            >
              {t("Confirm password")}
            </label>
            <input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--border)]
                         bg-[var(--background)] text-[var(--foreground)]
                         placeholder:text-[var(--muted-foreground)]
                         focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent
                         transition-shadow text-sm"
              placeholder="••••••••"
            />
          </div>

          {/* Error message */}
          {error && (
            <p
              role="alert"
              className="text-sm text-red-700 dark:text-red-300 bg-red-500/10 rounded-lg px-3 py-2"
            >
              {error}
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
            {loading ? t("Creating account…") : t("Create account")}
          </button>
        </form>
      </div>
      )}
      </div>
      )}

      <p className="mt-6 text-center text-sm text-[var(--muted-foreground)]">
        {t("Already have an account?")}{" "}
        <Link
          href="/login"
          className="text-[var(--primary)] hover:underline font-medium"
        >
          {t("Sign in")}
        </Link>
      </p>

      <p className="mt-3 text-center text-xs text-[var(--muted-foreground)]">
        {t("DeepTutor · Agent-Native Learning")}
      </p>
    </div>
  );
}
