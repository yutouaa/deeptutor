"use client";

import type { ComponentProps, ReactNode } from "react";
import { SettingSection } from "@/components/ui/page-kit";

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
