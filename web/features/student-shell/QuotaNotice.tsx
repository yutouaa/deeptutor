"use client";

import { useTranslation } from "react-i18next";
import type { PlanSnapshot } from "@/features/plans/types";
// 聊天页加载这个文件：从组件自己的文件引，不经过 `@/shared/ui`（那会多带 7 KB）。
import { InlineAlert } from "@/shared/ui/InlineAlert";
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
    <InlineAlert
      tone="warning"
      aria-live="polite"
      className="mx-3 mt-3 px-3 py-2 text-[12.5px]"
      action={
        !view && failed ? (
          <button
            type="button"
            onClick={onRetry}
            className="font-medium underline [@media(hover:none)]:-my-3 [@media(hover:none)]:min-h-11"
          >
            {t("Retry")}
          </button>
        ) : undefined
      }
    >
      {message}
    </InlineAlert>
  );
}
