"use client";

import { useTranslation } from "react-i18next";
import { cn } from "@/shared/ui";

/**
 * 换时间段的分段开关，后台各页共用一个。样子照官方的「原文 / 预览」
 * （`components/notebook/NotebookRecordRow.tsx`）：浅底色的一条，选中的那格浮起来。
 */
export function RangeButtons<T extends string | number>({
  options,
  value,
  onChoose,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChoose: (value: T) => void;
}) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={t("Time range")} className="flex w-fit max-w-full rounded-lg bg-muted/70 p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChoose(option.value)}
          className={cn(
            "min-h-10 whitespace-nowrap rounded-md px-3 text-[12.5px] font-medium transition-[background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] sm:px-3.5 sm:[@media(hover:hover)]:min-h-8",
            option.value === value
              ? "bg-[var(--background)] text-[var(--foreground)] shadow-sm"
              : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
