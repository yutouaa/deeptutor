"use client";

import { useTranslation } from "react-i18next";
import { LOGIN_CARD } from "./login-look";

/**
 * The one-line reminder under the message box. The same words sit in the
 * account page's full notice, so there is a single idea to learn.
 */
export function AiNoticeLine() {
  const { t } = useTranslation();
  return (
    <p className="px-6 pb-3 text-center text-[11.5px] leading-relaxed text-[var(--muted-foreground)]">
      {t("AI-generated answers may contain mistakes. Please check them against your textbook and teacher.")}
    </p>
  );
}

/**
 * The longer notice: the same points at self sign-up and on the account page.
 * The chat page loads this file for the line above, so keep `@/shared/ui` out of it (8 KB more there).
 */
export function AiNoticeList({ className }: { className: string }) {
  const { t } = useTranslation();
  return (
    <ul className={`list-disc space-y-1.5 pl-5 ${className}`}>
      <li>
        {t("Answers are written by AI and can be wrong or out of date. Use them to understand the idea, and check anything important against your textbook or teacher.")}
      </li>
      <li>
        {t("Do not send personal details such as ID numbers, home addresses or phone numbers, in text or in photos.")}
      </li>
      <li>
        {t("Do not use this service for anything unlawful, harmful or unsuitable for students.")}
      </li>
      <li>
        {t("Use the answers to learn the method, not only to copy the result.")}
      </li>
      <li>
        {t("The AI notes where you get stuck, from your questions and practice, to teach you better next time. This uses a little of your quota. You can see and delete these notes on the My account page.")}
      </li>
    </ul>
  );
}

/** The notice as a card of the sign-up page, which looks like the sign-in page beside it. */
export function AiNoticePanel() {
  const { t } = useTranslation();
  return (
    <section
      aria-label={t("Before you start")}
      className={`${LOGIN_CARD} py-6`}
    >
      <h2 className="text-sm font-semibold text-[var(--foreground)]">{t("Before you start")}</h2>
      <AiNoticeList className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]" />
    </section>
  );
}

/**
 * The tick under the notice. First sign-in and self sign-up both ask for it with
 * these words, and keep their button off until it is ticked.
 */
export function AiNoticeConfirm({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm text-[var(--foreground)] sm:[@media(hover:hover)]:min-h-0">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 shrink-0 accent-[var(--primary)]"
      />
      <span>{t("I have read and understood the notice above")}</span>
    </label>
  );
}
