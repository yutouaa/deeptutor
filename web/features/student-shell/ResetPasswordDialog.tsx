"use client";

import { useEffect, useState } from "react";
import type { TFunction } from "i18next";
import { Check, Copy, Wand2, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { UserAvatar } from "@/components/UserAvatar";
import { resetUserPassword, type UserRecord } from "@/lib/admin-api";
import { generatePassword } from "@/lib/random-password";
import {
  studentInviteTranslator,
  studentResetMessage,
  studentSignInUrl,
} from "./invite";

/**
 * 管理员给一个账号重置密码：填一个新密码（或点「生成」），提交后给出一段可以
 * 直接发给对方的消息。新密码只在这里显示一次，关掉就没了。
 * 学生收到的消息用学生的语言写，其余账号用管理员自己界面的语言。
 */
export function ResetPasswordDialog({
  user,
  onClose,
}: {
  user: UserRecord;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isStudent = user.preset === "student";
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  // 重置成功之后才有值。
  const [sentPassword, setSentPassword] = useState<string | null>(null);
  const [studentT, setStudentT] = useState<TFunction | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  useEffect(() => {
    if (!isStudent) return;
    let cancelled = false;
    void studentInviteTranslator(i18n).then((fixed) => {
      if (!cancelled) setStudentT(() => fixed);
    });
    return () => {
      cancelled = true;
    };
  }, [i18n, isStudent]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, submitting]);

  const messageT = isStudent ? studentT : (t as TFunction);
  const message =
    sentPassword !== null && messageT
      ? studentResetMessage(
          {
            url: studentSignInUrl(typeof window === "undefined" ? "" : window.location.origin),
            username: user.username,
            password: sentPassword,
          },
          messageT,
        )
      : "";

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    if (password.length < 8) {
      setError(t("Password must be at least 8 characters."));
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      await resetUserPassword(user.username, password);
      setSentPassword(password);
      setPassword("");
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Failed to reset password"));
    } finally {
      setSubmitting(false);
    }
  }

  async function copy() {
    if (!message) return;
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyFailed(true);
    }
  }

  const done = sentPassword !== null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--overlay)] px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-password-title"
      // 结果页里的新密码只显示这一次，点到外面不要把它关掉。
      onClick={done || submitting ? undefined : onClose}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-xl"
      >
        {done ? (
          <div className="space-y-3" data-testid="password-reset-result">
            <div>
              <h2
                id="reset-password-title"
                className="text-base font-semibold text-[var(--foreground)]"
              >
                {t("Password reset")}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--muted-foreground)]">
                {t("Send this to the account's owner. The password is only shown here.")}
              </p>
            </div>
            <textarea
              readOnly
              rows={5}
              value={message}
              aria-label={t("Message to send")}
              onFocus={(event) => event.currentTarget.select()}
              className="w-full resize-none rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-[13px] leading-relaxed text-[var(--foreground)] outline-none focus:border-[var(--ring)]"
            />
            {copyFailed ? (
              <p role="status" className="text-xs text-red-500">
                {t("Could not copy automatically. Select the text and copy it.")}
              </p>
            ) : null}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => void copy()}
                disabled={!message}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)] disabled:opacity-50"
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? t("Copied") : t("Copy")}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-[var(--foreground)] px-3 py-1.5 text-sm font-medium text-[var(--background)] hover:opacity-90"
              >
                {t("Done")}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="reset-password-title"
                className="text-base font-semibold text-[var(--foreground)]"
              >
                {t("Reset password")}
              </h2>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="rounded-md p-1 text-[var(--muted-foreground)] hover:bg-[var(--background)] hover:text-[var(--foreground)] disabled:opacity-40"
                aria-label={t("Close")}
              >
                <X size={16} />
              </button>
            </div>

            <div className="mb-4 flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--background)]/50 px-3 py-2.5">
              <UserAvatar
                username={user.username}
                userId={user.id}
                avatar={user.avatar}
                role={user.role}
                size={32}
              />
              <p className="min-w-0 truncate text-sm font-medium text-[var(--foreground)]">
                {user.username}
              </p>
            </div>

            <label
              htmlFor="reset-password-input"
              className="mb-1 block text-xs text-[var(--muted-foreground)]"
            >
              {t("New password (≥ 8 chars)")}
            </label>
            <div className="flex items-center gap-2">
              <input
                id="reset-password-input"
                type="text"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={submitting}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                autoFocus
                className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 font-mono text-sm text-[var(--foreground)] outline-none focus:border-[var(--ring)]"
              />
              <button
                type="button"
                onClick={() => setPassword(generatePassword())}
                disabled={submitting}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--foreground)] hover:bg-[var(--background)] disabled:opacity-40"
              >
                <Wand2 size={14} />
                {t("Generate")}
              </button>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-[var(--muted-foreground)]">
              {t(
                "Their current logins end right away, and they will set a new password the next time they sign in.",
              )}
            </p>

            {error && (
              <p role="alert" className="mt-3 text-xs text-red-500">
                {error}
              </p>
            )}

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="rounded-lg px-3 py-1.5 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)] disabled:opacity-40"
              >
                {t("Cancel")}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[var(--foreground)] px-3 py-1.5 text-sm font-medium text-[var(--background)] hover:opacity-90 disabled:opacity-40"
              >
                {submitting ? t("Resetting…") : t("Reset password")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
