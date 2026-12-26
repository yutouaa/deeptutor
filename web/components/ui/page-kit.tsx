"use client";

import type { ComponentProps, ReactNode } from "react";
import { ChevronDown, Loader2, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { pageActionClass } from "@/components/layout/FeaturePage";
import { inputClass, statusDotClass } from "@/components/settings/shared";
import { Button } from "@/shared/ui/Button";
import { cn } from "@/shared/ui/styles";

/*
 * 本 fork 自己的页面（学生端、后台、家长页、微信）共用的页面零件，写新页面先看这里。
 *
 * 长相全部照官方设置页，不另起一套：
 * - 页头 `SettingsPageHeader`（20px），右边的按钮用 `HEADER_BUTTON`、`RefreshButton`；
 * - 一块内容一张 `SettingSection` 卡片，一行一个 `SettingRow`，不是一行行的内容外面包 `SECTION_BODY`；
 * - 卡片里再套一层用 `subPanelClass`，输入框 `inputClass`、下拉框 `selectClass`；
 * - 表格用 `TABLE_HEAD`、`TABLE_ROW`（行间细线，外面不再画框），图表这类自己排版的一块用 `SECTION_FRAME`；
 * - 一人一张卡片的名单（学生用户页那种）用 `components/admin/AdminList.tsx`；
 * - 换时间段、二选一用 `SegmentedButtons`，点开才看的明细用 `MoreDetails`；
 * - 提示用 `InlineAlert`，状态用 `StatusChip` 或 `StatusLabel`，空的时候用 `EmptyState`，
 *   第一次读取用和真内容一样高的 `Skeleton`（这几样在 `@/shared/ui`）；
 * - 字号只有这几档：20 页标题、14 行标题和输入框、13.5 区块标题、13 说明、12.5 按钮和状态、12 附注；
 * - 字体一律继承，不写 `font-serif`、`font-mono`；颜色用主题里的，不写 `text-red-600` 这类；
 * - 页面有多宽、左右留多少由外壳定（后台是 `AdminShell`），页面自己不写。
 *
 * 这几条由 `eslint/own-pages-plugin.mjs` 在 `npm run lint` 里检查。
 */
export {
  inputClass,
  selectClass,
  selectOptionClass,
  SettingRow,
  SettingSection,
  SettingsPageHeader,
  subPanelClass,
} from "@/components/settings/shared";
export { pageActionClass };

/** 按钮的尺寸和官方页面里的按钮一样（12.5px、中等字重、rounded-lg）；手机上高度不低于 44px。 */
export const BUTTON_SIZE = "min-h-11 rounded-lg px-3.5 text-[12.5px] sm:[@media(hover:hover)]:min-h-10";

/** 卡片里的按钮：共用的 `Button`，换成上面这个尺寸。弹窗底部的按钮用原来的 `Button`。 */
export function ActionButton({ className, ...props }: ComponentProps<typeof Button>) {
  return <Button {...props} className={cn(BUTTON_SIZE, className)} />;
}

/** 选文件的输入框：里面那个按钮不用浏览器自带的样子。 */
export const FILE_INPUT = cn(
  inputClass,
  "cursor-pointer py-2 file:mr-3 file:rounded-md file:border-0 file:bg-[color-mix(in_srgb,var(--foreground)_6%,transparent)] file:px-2.5 file:py-0.5 file:text-[12.5px] file:font-medium file:text-foreground",
);

/** 勾选框和单选框：跟主题色走，不用浏览器自带的蓝。 */
export const CHECK_CLASS = "h-4 w-4 shrink-0 accent-[var(--primary)]";

/** 官方设置页里两行之间的细线（SettingRow 用的同一条）。 */
export const HAIRLINE = "border-t border-[color-mix(in_srgb,var(--border)_50%,transparent)]";

/** 标题下面不是一行行设置、而是一整块内容（说明、表单、按钮）时，上下留白每张卡片一样。 */
export const SECTION_BODY = "pb-4 pt-2";

/** 卡片的底色：表格里钉住的表头要和卡片同色，不然滚动时露馅。 */
export const SECTION_SURFACE = "bg-[color-mix(in_srgb,var(--muted)_10%,var(--background))]";
/** 卡片的边框和底色，和 `SettingSection` 一模一样：给自己排版的一块（图表、没有标题的表格）用。 */
export const SECTION_FRAME = cn("rounded-xl border border-[color-mix(in_srgb,var(--border)_60%,transparent)]", SECTION_SURFACE);

/** 区块标题：和 `SettingSection` 的标题一样，给 `SECTION_FRAME` 里自己写的标题用。 */
export const SECTION_TITLE = "text-[13.5px] font-semibold tracking-tight text-[var(--foreground)]";
/** 行标题：官方 SettingRow 的标题。 */
export const ROW_TITLE = "text-[14px] font-medium text-[var(--foreground)]";
/** 行下面的说明：官方 SettingRow 的说明。 */
export const ROW_TEXT = "text-pretty text-[13px] leading-relaxed text-[var(--muted-foreground)]";
/** 更小的附注（最近一条消息、有效期等）。 */
export const META_TEXT = "text-pretty text-[12px] leading-5 text-[var(--muted-foreground)]";

/** 卡片里一小组的标题（「模型」「中转站」这种）。 */
export const GROUP_TITLE = "text-[12.5px] font-medium text-[var(--muted-foreground)]";

/** 表头那一行和每一行：照官方设置里「模块」那张表。 */
export const TABLE_HEAD = "whitespace-nowrap text-[12.5px] text-[var(--muted-foreground)] [&>th]:font-medium";
export const TABLE_ROW = cn(HAIRLINE, "text-[13px] text-[var(--foreground)]");

const TOUCH_HEIGHT = "min-h-11 sm:[@media(hover:hover)]:min-h-9";

/** 页头右边的按钮和链接：手机和平板上够手指点。 */
export const HEADER_BUTTON = cn(pageActionClass("secondary"), TOUCH_HEIGHT);
/** 页头里最要紧的那一个（一页最多一个）。 */
export const HEADER_BUTTON_PRIMARY = cn(pageActionClass("primary"), TOUCH_HEIGHT);

/** 卡片里的文字链接：去别的页面看详情。 */
export const TEXT_LINK =
  "inline-flex items-center text-[12.5px] font-medium text-[var(--primary)] hover:underline [@media(hover:none)]:-my-3 [@media(hover:none)]:min-h-11";

/** `disabled`：别的操作正在跑，这时先不让刷新；转圈只看 `loading`。 */
export function RefreshButton({
  loading,
  disabled,
  onClick,
}: {
  loading: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  const Icon = loading ? Loader2 : RefreshCw;
  return (
    <button type="button" onClick={onClick} disabled={loading || disabled} aria-busy={loading || undefined} className={HEADER_BUTTON}>
      <Icon aria-hidden className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
      {t("Refresh")}
    </button>
  );
}

/** 提示框（`InlineAlert` 的 `action`）右边的「重试」。 */
export function RetryButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="font-medium underline disabled:opacity-50 [@media(hover:none)]:-my-3 [@media(hover:none)]:min-h-11"
    >
      {t("Retry")}
    </button>
  );
}

export interface Figure {
  label: string;
  value: ReactNode;
  note?: string;
  /** 这个数不好看（没答成、要处理），用红字。 */
  bad?: boolean;
}

/**
 * 一排总数：上面小字写是什么，下面是数，尺寸照官方用量页那一排。不给每个数各画一个框。
 * 一页里要排很多组（每个学生一组）时用 `small`，数和行标题一样大。
 */
export function Figures({
  items,
  small,
  className,
}: {
  items: readonly Figure[];
  small?: boolean;
  className?: string;
}) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-4", className)}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className={META_TEXT}>{item.label}</dt>
          <dd
            className={cn(
              "tabular-nums",
              small ? "text-[14px] font-medium" : "mt-0.5 text-[20px] font-semibold leading-7 tracking-tight",
              item.bad ? "text-destructive" : "text-[var(--foreground)]",
            )}
          >
            {item.value}
          </dd>
          {item.note ? <dd className={cn(META_TEXT, "break-words tabular-nums")}>{item.note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

export type DotTone = "ok" | "wait" | "bad" | "off";

/** 官方的状态点（SettingsStatusPanel）：颜色之外还有文字，不靠颜色传达。 */
export const DOT_TONE: Record<DotTone, string> = {
  ok: statusDotClass(true, false),
  wait: "bg-warning",
  bad: statusDotClass(false, true),
  off: statusDotClass(false, false),
};

export function StatusLabel({ tone, children }: { tone: DotTone; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--foreground)]">
      <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${DOT_TONE[tone]}`} />
      {children}
    </span>
  );
}

/** 点开才看的明细：一行字加一个小箭头。`onToggle` 给「点开了才去读、才去画」用。 */
export function MoreDetails({
  label,
  ariaLabel,
  onToggle,
  children,
}: {
  label: string;
  ariaLabel?: string;
  onToggle?: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <details className="group" onToggle={onToggle && ((event) => onToggle(event.currentTarget.open))}>
      <summary
        aria-label={ariaLabel}
        className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 text-[12.5px] font-medium text-[var(--foreground)] sm:[@media(hover:hover)]:min-h-8 [&::-webkit-details-marker]:hidden"
      >
        {label}
        <ChevronDown aria-hidden className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
      </summary>
      {children}
    </details>
  );
}

/** 二选一、换时间段这类小切换：一条浅灰底，选中的一格是白的（样子照官方设置里的分段开关）。 */
export function SegmentedButtons<Value extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: Value;
  options: readonly { value: Value; label: string }[];
  onChange: (value: Value) => void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-0.5 rounded-lg bg-muted p-0.5">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => {
              if (!active) onChange(option.value);
            }}
            className={cn(
              "min-h-8 rounded-md px-3 text-[12.5px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:opacity-50 [@media(hover:none)]:min-h-11",
              active
                ? "bg-[var(--card)] text-[var(--foreground)]"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
