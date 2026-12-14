"use client";

import { useEffect, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { Check, Copy, Wand2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { UserAvatar } from "@/components/UserAvatar";
import { inputClass } from "@/components/settings/shared";
import { resetUserPassword, type UserRecord } from "@/lib/admin-api";
import { generatePassword } from "@/lib/random-password";
import { Button, Dialog, InlineAlert } from "@/shared/ui";
import {
  studentInviteTranslator,
  studentResetMessage,
  studentSignInUrl,
} from "./invite";

const FORM_ID = "reset-password-form";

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

  // 提交成功后表单消失，焦点会落到页面上；把它交给要发出去的那段消息，方便直接复制。
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const done = sentPassword !== null;
  useEffect(() => {
    if (done) messageRef.current?.focus();
  }, [done]);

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

  return (
    <Dialog
      open
      size="sm"
      title={done ? t("Password reset") : t("Reset password")}
      closeLabel={t("Close")}
      closeTooltip={false}
      busy={submitting}
      // 结果页里的新密码只显示这一次，点到外面不要把它关掉。
      closeOnBackdrop={!done}
      onClose={onClose}
      footer={
        done ? (
          <>
            <Button
              variant="ghost"
              icon={copied ? <Check aria-hidden size={14} /> : <Copy aria-hidden size={14} />}
              onClick={() => void copy()}
              disabled={!message}
            >
              {copied ? t("Copied") : t("Copy")}
            </Button>
            <Button onClick={onClose}>{t("Done")}</Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={submitting}>
              {t("Cancel")}
            </Button>
            <Button type="submit" form={FORM_ID} loading={submitting}>
              {submitting ? t("Resetting…") : t("Reset password")}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <div className="grid gap-3" data-testid="password-reset-result">
          <p className="text-sm leading-5 text-muted-foreground">
            {t("Send this to the account's owner. The password is only shown here.")}
          </p>
          <textarea
            ref={messageRef}
            readOnly
            rows={5}
            value={message}
            aria-label={t("Message to send")}
            onFocus={(event) => event.currentTarget.select()}
            className={`${inputClass} resize-none text-[13px] leading-relaxed`}
          />
          {copyFailed ? (
            <p role="status" className="text-xs text-destructive">
              {t("Could not copy automatically. Select the text and copy it.")}
            </p>
          ) : null}
        </div>
      ) : (
        <form id={FORM_ID} onSubmit={handleSubmit} className="grid gap-4">
          <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/40 px-3 py-2.5">
            <UserAvatar
              username={user.username}
              userId={user.id}
              avatar={user.avatar}
              role={user.role}
              size={32}
            />
            <p className="min-w-0 truncate text-sm font-medium text-foreground">{user.username}</p>
          </div>

          <div className="grid gap-1.5">
            <label htmlFor="reset-password-input" className="text-sm font-medium text-foreground">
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
                data-autofocus
                className={`${inputClass} min-w-0 flex-1 font-mono`}
              />
              <Button
                variant="secondary"
                icon={<Wand2 aria-hidden size={14} />}
                onClick={() => setPassword(generatePassword())}
                disabled={submitting}
                className="shrink-0"
              >
                {t("Generate")}
              </Button>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">
              {t(
                "Their current logins end right away, and they will set a new password the next time they sign in.",
              )}
            </p>
          </div>

          {error && <InlineAlert tone="danger">{error}</InlineAlert>}
        </form>
      )}
    </Dialog>
  );
}
