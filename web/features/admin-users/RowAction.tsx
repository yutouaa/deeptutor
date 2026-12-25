"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn, Tooltip } from "@/shared/ui";

const BASE =
  "rounded-lg p-1.5 text-[var(--muted-foreground)] transition-colors disabled:cursor-not-allowed disabled:opacity-30 " +
  // On a phone the icon grows into a labelled button, so the action can be hit with a thumb.
  "max-md:inline-flex max-md:items-center max-md:gap-1.5 max-md:border max-md:border-[var(--border)] max-md:px-3 max-md:py-2 max-md:text-sm";
const TONE = {
  default: "hover:bg-[var(--background)] hover:text-[var(--foreground)]",
  danger: "hover:bg-red-500/10 hover:text-red-500",
} as const;

/**
 * One icon action in a user row: a tooltip and aria-label on desktop, a labelled button on a
 * phone. Pass `href` for a link, `onClick` for a button.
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
  /** Visible text on a phone. */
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
      <span className="md:hidden">{text}</span>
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
