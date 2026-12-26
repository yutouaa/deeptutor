"use client";

import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { HAIRLINE, SettingSection, TEXT_LINK } from "@/components/ui/page-kit";
import { cn } from "@/shared/ui";
import type { SetupStep, SetupStepId } from "./setup-checklist";

const LABEL: Record<SetupStepId, string> = {
  model: "Add a model that can be sold to students",
  template: "Create a plan template",
  student: "Create a student account",
  plan: "Give a student a plan",
};

/** 链接文字：模型一步在目录里已有模型但卖不了时，去套餐页看原因。 */
function actionLabel(step: SetupStep): string {
  if (step.id === "model") return step.href === "/admin/plans" ? "See why models cannot be sold" : "Open model settings";
  if (step.id === "student") return "Open students";
  return "Open plans";
}

/**
 * 总览页上的上线前清单：四件事依次做完就不再出现。管理员第一次打开后台时，
 * 不用先读部署手册才知道「下一步该去哪」。
 */
export function SetupChecklist({ steps }: { steps: SetupStep[] }) {
  const { t } = useTranslation();
  const firstOpen = steps.find((step) => !step.done)?.id;
  return (
    <section aria-label={t("Get ready for your first students")}>
      <SettingSection title={t("Get ready for your first students")}>
        <ol className="pb-2">
          {steps.map((step, index) => (
            <li
              key={step.id}
              className={cn(HAIRLINE, "flex flex-wrap items-center gap-x-2.5 gap-y-1 py-2.5 first:border-t-0")}
              data-done={step.done ? "true" : "false"}
            >
              {step.done ? (
                <CheckCircle2 size={15} className="shrink-0 text-[var(--success)]" aria-hidden="true" />
              ) : (
                <Circle size={15} className="shrink-0 text-[var(--muted-foreground)]" aria-hidden="true" />
              )}
              <span className={cn("min-w-0 flex-1 text-[13px]", step.done ? "text-[var(--muted-foreground)] line-through" : "font-medium")}>
                {index + 1}. {t(LABEL[step.id])}
              </span>
              {step.done ? null : (
                <Link href={step.href} className={cn(TEXT_LINK, "shrink-0", step.id !== firstOpen && "font-normal")}>
                  {t(actionLabel(step))}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </SettingSection>
    </section>
  );
}
