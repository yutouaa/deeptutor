"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { TFunction } from "i18next";
import { Check, Copy } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ActionButton, BUTTON_SIZE, HEADER_BUTTON_PRIMARY, inputClass, META_TEXT } from "@/components/ui/page-kit";
import { cn, InlineAlert } from "@/shared/ui";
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
        <p className={cn(META_TEXT, showHeading && "mt-1")}>
          {t("Send this to the student. The password is only shown here.")}
        </p>
      </div>
      <textarea
        readOnly
        rows={6}
        value={message}
        aria-label={t("Message for the student")}
        onFocus={(event) => event.currentTarget.select()}
        className={`${inputClass} resize-none`}
      />
      {copyFailed ? (
        <p role="status" className="text-xs text-destructive">
          {t("Could not copy automatically. Select the text and copy it.")}
        </p>
      ) : null}
      <InlineAlert tone="warning">{t("The student cannot ask anything until a plan is set up.")}</InlineAlert>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <ActionButton
          variant="ghost"
          icon={copied ? <Check aria-hidden size={14} /> : <Copy aria-hidden size={14} />}
          onClick={() => void copy()}
          disabled={!message}
        >
          {copied ? t("Copied") : t("Copy")}
        </ActionButton>
        <Link
          href={studentPlanPath(userId)}
          className={cn(HEADER_BUTTON_PRIMARY, BUTTON_SIZE)}
        >
          {t("Set up a plan")}
        </Link>
        <ActionButton variant="ghost" onClick={onDone}>
          {t("Done")}
        </ActionButton>
      </div>
    </div>
  );
}
