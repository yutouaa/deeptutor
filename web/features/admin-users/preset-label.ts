import type { TFunction } from "i18next";
import type { AccountPreset } from "@/lib/admin-api";

/**
 * 账号类型的叫法，用户页、授权页和新建对话框都用这一处；没有 preset 的老账号
 * 按普通账号算。key 写成字面量，i18n 审计才看得到。
 */
export function presetLabel(t: TFunction, preset: AccountPreset | undefined | null): string {
  switch (preset) {
    case "student":
      return t("Student");
    case "learner":
      return t("Learner");
    case "custom":
      return t("Custom");
    default:
      return t("Standard");
  }
}
