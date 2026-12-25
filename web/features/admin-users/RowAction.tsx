"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn, Tooltip } from "@/shared/ui";

const BASE =
  "rounded-lg p-1.5 text-[var(--muted-foreground)] transition-colors disabled:cursor-not-allowed disabled:opacity-30 " +
  // Below 1024 px the icon grows into a labelled button, so the action can be hit with a thumb.
  // A wider touch screen (a tablet on its side) has no hover to show the tooltip either: there
  // the name goes under the icon.
  "max-lg:inline-flex max-lg:items-center max-lg:gap-1.5 max-lg:border max-lg:border-[var(--border)] max-lg:px-3 max-lg:py-2 max-lg:text-sm " +
  "sm:max-lg:px-2.5 sm:max-lg:text-[13px] [@media(hover:none)]:min-h-11 [@media(hover:none)]:lg:inline-flex [@media(hover:none)]:lg:min-w-[52px] [@media(hover:none)]:lg:max-w-[76px] [@media(hover:none)]:lg:flex-col [@media(hover:none)]:lg:items-center [@media(hover:none)]:lg:justify-center [@media(hover:none)]:lg:gap-1 [@media(hover:none)]:lg:px-1 [@media(hover:none)]:lg:text-center [@media(hover:none)]:lg:text-[11px] [@media(hover:none)]:lg:leading-tight";
const TONE = {
  default: "hover:bg-[var(--background)] hover:text-[var(--foreground)]",
  danger: "hover:bg-red-500/10 hover:text-red-500",
} as const;

/**
 * One icon action in a user row: a tooltip and aria-label on desktop, a labelled button
 * below 1024 px. Pass `href` for a link, `onClick` for a button.
 */
export function RowAction({
  label,
  text,
  icon,
  href,
  onClick,
  disabled,
  busy = false,
  tone = "default",
}: {
  /** Tooltip and accessible name. */
  label: string;
  /** Visible text wherever a finger does the pointing. */
  text: string;
  icon: ReactNode;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  /** The action is running: no second press, and a spinner in place of the icon. */
  busy?: boolean;
  tone?: keyof typeof TONE;
}) {
  const className = cn(BASE, TONE[tone], busy && "disabled:opacity-70");
  const content = (
    <>
      {busy ? <Loader2 aria-hidden size={15} className="animate-spin" /> : icon}
      <span className="lg:hidden [@media(hover:none)]:lg:block">{text}</span>
    </>
  );
  return (
    <Tooltip label={label} side="top">
      {href ? (
        <Link href={href} aria-label={label} className={className}>
          {content}
        </Link>
      ) : (
        <button type="button" onClick={onClick} disabled={disabled || busy} aria-busy={busy || undefined} aria-label={label} className={className}>
          {content}
        </button>
      )}
    </Tooltip>
  );
}
