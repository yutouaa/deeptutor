"use client";

/* eslint-disable own-pages/page-frame -- 名单的圆角和浅影子只在这里写一次，别的页面用这里导出的 */

import { useId, type ComponentProps, type ComponentPropsWithRef, type CSSProperties, type ReactNode } from "react";
import { Search, X, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/ui/styles";

// 后台名单共用的几块。照官方 `modern.css` 里「没有框的面板」那一段：一片浅底，里面的东西靠空隙和
// 底色分开，不画边框、表头和横线。别的后台名单直接用这几个；页头用官方的 `SettingsPageHeader`。

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]";

const TONES = {
  quiet: "text-[var(--muted-foreground)] [@media(hover:hover)]:hover:bg-[var(--accent)] [@media(hover:hover)]:hover:text-[var(--foreground)]",
  // 官方页头上的「新建……」：一层浅灰底，不是整块蓝。
  primary:
    "bg-[color-mix(in_srgb,var(--foreground)_5%,transparent)] px-3 text-[var(--foreground)] [@media(hover:hover)]:hover:bg-[color-mix(in_srgb,var(--foreground)_9%,transparent)]",
  danger:
    "bg-[color-mix(in_srgb,var(--destructive)_10%,transparent)] px-3 text-destructive [@media(hover:hover)]:hover:bg-[color-mix(in_srgb,var(--destructive)_16%,transparent)]",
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
        "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12.5px] font-medium transition-colors disabled:opacity-50 [@media(hover:hover)]:h-8 [@media(hover:hover)]:!min-h-8 [@media(hover:none)]:min-h-11 [@media(hover:none)]:min-w-11",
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

/** 一组的浅底。第一次读取的占位也用它。 */
export function listGroupClass(color?: string) {
  return cn(
    "relative rounded-[22px] p-2 pt-1",
    // 颜色底下垫一点点暖墨色，和旁边的侧栏是一家的，白卡片也浮得起来。
    color
      ? "bg-[color-mix(in_srgb,var(--tone)_8%,color-mix(in_srgb,var(--foreground)_1.5%,var(--background)))]"
      : "bg-[color-mix(in_srgb,var(--foreground)_4%,var(--background))]",
  );
}

/**
 * 名单里的一组：一片浅底，上面是组名和人数，下面是卡片（`<li>`，样子用 `listCardClass`）。给了
 * `color` 就带一点那个颜色，不给就是中性的浅灰。`className` 写卡片怎么排，比如 `grid-cols-2`。
 */
export function ListGroup({
  title,
  count,
  color,
  className,
  children,
  ...props
}: Omit<ComponentProps<"section">, "title" | "color"> & { title: string; count: number; color?: string }) {
  const heading = useId();
  return (
    <section
      {...props}
      aria-labelledby={heading}
      style={{ "--tone": color } as CSSProperties}
      className={listGroupClass(color)}
    >
      <div className="flex min-h-11 items-center gap-2 pl-3 pr-2 [@media(hover:none)]:pr-1">
        {color && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-[var(--tone)]" />}
        <h2 id={heading} className="text-[13.5px] font-semibold text-[var(--foreground)]">
          {title}
        </h2>
        {/* 和下面的「⋯」对在一条线上。 */}
        <span className="ml-auto w-9 text-center text-[13px] tabular-nums text-[var(--muted-foreground)] [@media(hover:none)]:w-11">
          {count}
        </span>
      </div>
      <ul className={cn("grid gap-2", className)}>{children}</ul>
    </section>
  );
}

/** 组里占满一整行、展开来看的一块：圆角和卡片一样，没有影子。 */
export const LIST_PANEL = "rounded-[14px] bg-[var(--card)]";

/** 组里的一张卡片：没有边框的白纸，只有很浅的影子；指到时影子深一点，勾上时换成主题色的浅底。 */
export function listCardClass(selected = false) {
  return cn(
    "rounded-[14px] transition-[box-shadow,background-color] duration-150",
    selected
      ? "bg-[color-mix(in_srgb,var(--primary)_12%,var(--card))] dark:bg-[color-mix(in_srgb,var(--primary)_16%,var(--background))]"
      : "bg-[var(--card)] [box-shadow:0_1px_2px_rgb(15_15_15/0.05)] dark:bg-[color-mix(in_srgb,var(--foreground)_8%,var(--background))] [@media(hover:hover)]:hover:[box-shadow:0_2px_10px_-2px_rgb(15_15_15/0.12)] dark:[@media(hover:hover)]:hover:bg-[color-mix(in_srgb,var(--foreground)_11%,var(--background))]",
  );
}

/**
 * 选人时浮在页面底部的一条。固定在底部：放在页面里的话，它一出现名单就往下挪，下一下会点错人。
 * 外层铺满正文那一栏（1024 起让开 232px 的侧栏）好和名单对齐居中，它自己不挡点击。
 */
export function SelectionBar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 flex justify-center lg:left-[248px]">
      <div className="pointer-events-auto flex w-full max-w-md animate-pop-in flex-wrap items-center gap-1 rounded-[16px] bg-[var(--popover)] py-2 pl-4 pr-2 [box-shadow:var(--dt-shadow-md,var(--shadow-raised))]">
        <span role="status" className="text-[13px] text-[var(--foreground)]">
          {label}
        </span>
        {/* 有的语言字长，窄屏上一行放不下时按钮整组换到下一行。 */}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">{children}</div>
      </div>
    </div>
  );
}
