"use client";

import { useTranslation } from "react-i18next";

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

/** The longer notice shown at first sign-in and on the account page. */
export function AiNoticePanel() {
  const { t } = useTranslation();
  return (
    <section
      aria-label={t("Before you start")}
      className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-sm"
    >
      <h2 className="text-sm font-semibold text-[var(--foreground)]">{t("Before you start")}</h2>
      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--muted-foreground)]">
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
      </ul>
    </section>
  );
}
