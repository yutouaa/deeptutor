"use client";

import { X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { subscribeNotifications, type Notification } from "@/lib/notifications";

/** Matches `--motion-fast`. */
const LEAVE_MS = 120;

/**
 * Renders the toast stack in the bottom-right. Mounted once at the
 * workspace layout level — every call to `notify()` from anywhere in the
 * app appears here.
 *
 * Each toast lives for its own `durationMs`, then auto-dismisses. Users
 * can also dismiss manually via the X button. The viewport itself is
 * `aria-live="polite"` so assistive tech announces new toasts as they
 * arrive, without barging in on whatever the user was reading.
 */
export default function ToastViewport() {
  const { t } = useTranslation();
  const [toasts, setToasts] = useState<(Notification & { leaving?: boolean })[]>([]);

  // Fade out first, then drop it. The timer and the X can both ask for the same
  // toast; the second request finds it leaving or gone and changes nothing.
  const dismiss = useCallback((id: number) => {
    setToasts((prev) =>
      prev.map((toast) => (toast.id === id ? { ...toast, leaving: true } : toast)),
    );
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
    }, LEAVE_MS);
  }, []);

  useEffect(() => {
    return subscribeNotifications((toast) => {
      setToasts((prev) => [...prev, toast]);
      // No cleanup needed — listener stays alive for the component's life;
      // individual setTimeouts are GC'd after they fire.
      window.setTimeout(() => dismiss(toast.id), toast.durationMs);
    });
  }, [dismiss]);

  // Mounted even when empty: a live region announces what is added to it, not
  // what it arrives with.
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed bottom-6 right-6 z-[200] flex flex-col items-end gap-2 max-md:left-6"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`animate-pop-in flex max-w-full items-start gap-3 rounded-xl border px-4 py-3 shadow-lg transition-[opacity,transform] duration-[var(--motion-fast)] md:max-w-sm ${
            toast.leaving ? "translate-y-1 opacity-0" : "pointer-events-auto"
          } ${toneClass(toast.tone)}`}
        >
          <span className="flex-1 text-[13px] leading-relaxed">
            {toast.message}
          </span>
          <button
            type="button"
            onClick={() => dismiss(toast.id)}
            className="relative rounded p-0.5 opacity-60 transition-opacity before:absolute before:-inset-3 before:content-[''] hover:opacity-100"
            aria-label={t("Dismiss")}
          >
            <X size={14} strokeWidth={1.8} />
          </button>
        </div>
      ))}
    </div>
  );
}

function toneClass(tone: Notification["tone"]): string {
  switch (tone) {
    case "error":
      return "border-destructive/30 bg-[color-mix(in_srgb,var(--destructive)_10%,var(--card))] text-[var(--destructive)]";
    case "success":
      return "border-emerald-500/30 bg-[color-mix(in_srgb,#10b981_10%,var(--card))] text-emerald-700 dark:text-emerald-300";
    default:
      return "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]";
  }
}
