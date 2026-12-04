"use client";

import { useTranslation } from "react-i18next";
import type { PlanSnapshot } from "@/features/plans/types";
import { quotaView } from "./quota";
import { quotaMessage } from "./quota-copy";

/**
 * The line above the message box when sending is not possible because of the
 * plan: no plan yet, expired, used up. While there is quota left it says
 * nothing, so a working student sees no plan chrome in the way. The numbers
 * themselves live on the sidebar's quota card.
 */
export function StudentQuotaNotice({
  snapshot,
  checking,
  failed,
  onRetry,
}: {
  snapshot: PlanSnapshot | null;
  checking: boolean;
  failed: boolean;
  onRetry: () => void;
}) {
  const { t, i18n } = useTranslation();
  const view = quotaView(snapshot);
  let message: string | null = null;
  if (view) message = quotaMessage(view, t, i18n.language);
  else if (failed && !checking) message = t("Could not check your quota right now.");
  if (!message) return null;
  return (
    <p
      role="status"
      aria-live="polite"
      className="px-4 pt-3 text-[12.5px] leading-relaxed text-[var(--muted-foreground)]"
    >
      {message}
      {!view && failed ? (
        <>
          {" "}
          <button
            type="button"
            onClick={onRetry}
            className="underline underline-offset-2 hover:text-[var(--foreground)]"
          >
            {t("Retry")}
          </button>
        </>
      ) : null}
    </p>
  );
}
