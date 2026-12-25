"use client";

import type { ComponentProps, ReactNode } from "react";
import { inputClass, selectClass, SettingSection } from "@/components/settings/shared";
import { cn } from "@/shared/ui";

/** 标题下面不是一行行设置、而是一整块内容（说明、表单、按钮）时用它，上下留白每张卡片一样。 */
export const SECTION_BODY = "pb-4 pt-2";

// 官方设置页的输入框和下拉框。手机上字号不小于 16px，否则 iPhone 一点就把页面放大。
const PHONE_TEXT = "text-base sm:text-[14px] sm:leading-5";
export const FIELD_INPUT = cn(inputClass, PHONE_TEXT);
export const FIELD_SELECT = cn(selectClass, PHONE_TEXT);

/**
 * 账号页的一张卡片：就是官方设置页的 `SettingSection`，外面包一层放测试编号和淡入。
 * 这一页所有卡片都用它，不要各自再写边框、圆角、标题字号。
 */
export function AccountSection({
  testId,
  className,
  children = null,
  ...section
}: Omit<ComponentProps<typeof SettingSection>, "children"> & {
  testId?: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div data-testid={testId} className={className}>
      <SettingSection {...section}>{children}</SettingSection>
    </div>
  );
}
