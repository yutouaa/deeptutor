"use client";

import type { ComponentPropsWithRef, ReactNode } from "react";
import { Search, X, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/ui/styles";

// 后台列表页共用的几块。样子都是官方现成的（`modern.css` 里「没有框的面板」那一段：`.dt-panel`、
// `.dt-quiet-button`、浮条），别的后台页面直接用这几个，不另画边框、表头和横线。
// 页头用官方的 `SettingsPageHeader`，名单的底用 `dt-panel`。

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]";

const TONES = {
  quiet: "text-[var(--muted-foreground)] [@media(hover:hover)]:hover:bg-[var(--accent)] [@media(hover:hover)]:hover:text-[var(--foreground)]",
  // 官方页头上的「新建……」：一层浅灰底，不是整块蓝。
  primary:
    "bg-[rgb(var(--dt-ink,55_53_47)/0.05)] px-3 font-medium text-[var(--foreground)] [@media(hover:hover)]:hover:bg-[rgb(var(--dt-ink,55_53_47)/0.085)]",
  danger:
    "bg-[color-mix(in_srgb,var(--destructive)_10%,transparent)] px-3 font-medium text-[color-mix(in_srgb,var(--destructive)_75%,var(--foreground))] dark:text-[color-mix(in_srgb,var(--destructive)_60%,var(--foreground))] [@media(hover:hover)]:hover:bg-[color-mix(in_srgb,var(--destructive)_16%,transparent)]",
} as const;

/** 页头、工具栏和浮条上的按钮：平时只有字，不画框。手指点的设备上有 44 高。 */
export function ToolbarButton({
  icon: Icon,
  spinning = false,
  tone = "quiet",
  className,
  children,
  ...props
}: ComponentPropsWithRef<"button"> & {
  /** 手机上窄，只写字。 */
  icon?: LucideIcon;
  spinning?: boolean;
  tone?: keyof typeof TONES;
}) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        FOCUS,
        // 页头的全局样式把里面的按钮撑到 44，用鼠标的电脑上不用那么高。
        "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] px-2.5 text-[13px] transition-colors disabled:opacity-50 [@media(hover:hover)]:h-8 [@media(hover:hover)]:!min-h-8 [@media(hover:none)]:min-h-11 [@media(hover:none)]:min-w-11",
        TONES[tone],
        className,
      )}
    >
      {Icon && <Icon aria-hidden size={15} strokeWidth={1.8} className={cn("max-sm:hidden", spinning && "animate-spin")} />}
      {children}
    </button>
  );
}

/** 名单上面的搜索框：填色的长条，没有边框（照官方设置页的搜索）。 */
export function SearchField({
  value,
  onChange,
  label,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <div role="search" className={cn("relative min-w-0 flex-1 sm:max-w-[300px]", className)}>
      <Search
        aria-hidden
        size={15}
        strokeWidth={1.8}
        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]"
      />
      <input
        type="search"
        name="search"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="block h-9 w-full rounded-full bg-[var(--muted)] pl-9 pr-10 text-[13px] text-[var(--foreground)] transition-shadow focus:outline-none placeholder:text-muted-foreground/80 focus:[box-shadow:0_0_0_1px_color-mix(in_srgb,var(--primary)_45%,transparent),0_0_0_4px_color-mix(in_srgb,var(--primary)_10%,transparent)] max-sm:text-base [@media(hover:none)]:h-11 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          aria-label={t("Clear search")}
          onClick={(event) => {
            onChange("");
            // 这个按钮跟着就没了：光标回到输入框，不掉到页面开头。
            event.currentTarget.parentElement?.querySelector("input")?.focus();
          }}
          className={cn(
            FOCUS,
            "absolute inset-y-0 right-0 grid w-10 place-items-center rounded-full text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
          )}
        >
          <X aria-hidden size={14} />
        </button>
      )}
    </div>
  );
}

/**
 * 选人时浮在页面底部的一条。固定在底部：放在页面里的话，它一出现名单就往下挪，下一下会点错人。
 * 外层铺满正文那一栏（1024 起让开 232px 的侧栏）好和名单对齐居中，它自己不挡点击。
 */
export function SelectionBar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 flex justify-center lg:left-[248px]">
      <div className="pointer-events-auto flex w-full max-w-md animate-pop-in flex-wrap items-center gap-1 rounded-2xl bg-[var(--popover)] py-2 pl-4 pr-2 [box-shadow:var(--dt-shadow-md,var(--shadow-raised))]">
        <span role="status" className="text-[13px] text-[var(--foreground)]">
          {label}
        </span>
        {/* 有的语言字长，窄屏上一行放不下时按钮整组换到下一行。 */}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">{children}</div>
      </div>
    </div>
  );
}
