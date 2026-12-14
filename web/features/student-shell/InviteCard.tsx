"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { TFunction } from "i18next";
import { Check, Copy } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  studentInviteMessage,
  studentInviteTranslator,
  studentPlanPath,
  studentSignInUrl,
} from "./invite";

/**
 * What the administrator sees right after creating a student: the message to
 * send them, and the next step — opening a plan, without which the student can
 * sign in but not ask anything.
 */
export function StudentInviteCard({
  userId,
  username,
  password,
  onDone,
  showHeading = true,
}: {
  userId: string;
  username: string;
  password: string;
  onDone: () => void;
  /** Turn off when a dialog title above already says "Account created". */
  showHeading?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  // The message is written in the student's language, which can differ from the
  // language of this screen, so it waits for that language to be ready.
  const [studentT, setStudentT] = useState<TFunction | null>(null);
  useEffect(() => {
    let cancelled = false;
    void studentInviteTranslator(i18n).then((fixed) => {
      if (!cancelled) setStudentT(() => fixed);
    });
    return () => {
      cancelled = true;
    };
  }, [i18n]);
  const message = studentT
    ? studentInviteMessage(
        {
          url: studentSignInUrl(typeof window === "undefined" ? "" : window.location.origin),
          username,
          password,
        },
        studentT,
      )
    : "";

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
    <div className="space-y-3" data-testid="student-invite">
      <div>
        {showHeading ? (
          <h2 className="text-base font-semibold text-[var(--foreground)]">{t("Account created")}</h2>
        ) : null}
        <p className={`${showHeading ? "mt-1 " : ""}text-xs leading-relaxed text-[var(--muted-foreground)]`}>
          {t("Send this to the student. The password is only shown here.")}
        </p>
      </div>
      <textarea
        readOnly
        rows={6}
        value={message}
        aria-label={t("Message for the student")}
        onFocus={(event) => event.currentTarget.select()}
        className="w-full resize-none rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-[13px] leading-relaxed text-[var(--foreground)] outline-none focus:border-[var(--ring)]"
      />
      {copyFailed ? (
        <p role="status" className="text-xs text-red-500">
          {t("Could not copy automatically. Select the text and copy it.")}
        </p>
      ) : null}
      <p className="text-[11px] leading-relaxed text-[var(--muted-foreground)]">
        {t("The student cannot ask anything until a plan is set up.")}
      </p>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => void copy()}
          disabled={!message}
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)] disabled:opacity-50"
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? t("Copied") : t("Copy")}
        </button>
        <Link
          href={studentPlanPath(userId)}
          className="rounded-lg bg-[var(--foreground)] px-3 py-1.5 text-sm font-medium text-[var(--background)] hover:opacity-90"
        >
          {t("Set up a plan")}
        </Link>
        <button
          type="button"
          onClick={onDone}
          className="rounded-lg px-3 py-1.5 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        >
          {t("Done")}
        </button>
      </div>
    </div>
  );
}
