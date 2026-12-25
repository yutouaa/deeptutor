"use client";

import type { LucideIcon } from "lucide-react";
import Tooltip from "@/shared/ui/Tooltip";

/** 图标还是官方的大小，手指点的设备上可点的范围放大到 36×44，旁边的不会叠上。 */
export const TOUCH_HIT_AREA =
  "relative [@media(hover:none)]:after:absolute [@media(hover:none)]:after:-inset-x-1.5 [@media(hover:none)]:after:-inset-y-2.5 [@media(hover:none)]:after:content-['']";
/** 上面那种按钮排成一行时的间距。 */
export const TOUCH_ROW_GAP = "gap-1 [@media(hover:none)]:gap-3";

export function RoughActionButton({
  icon: Icon,
  label,
  onClick,
  disabled,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Tooltip label={label} side="top">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        className={`inline-flex min-h-6 min-w-6 items-center justify-center rounded-md p-1 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)]/50 hover:text-[var(--foreground)] disabled:cursor-not-allowed disabled:opacity-35 ${TOUCH_HIT_AREA}`}
      >
        <Icon size={15} strokeWidth={1.5} />
      </button>
    </Tooltip>
  );
}
