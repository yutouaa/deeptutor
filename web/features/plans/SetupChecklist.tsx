"use client";

import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { useTranslation } from "react-i18next";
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
    <section aria-label={t("Get ready for your first students")} className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 md:p-5">
      <h2 className="font-serif text-lg font-semibold">{t("Get ready for your first students")}</h2>
      <ol className="mt-3 space-y-2">
        {steps.map((step, index) => (
          <li key={step.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-done={step.done ? "true" : "false"}>
            {step.done ? (
              <CheckCircle2 size={16} className="shrink-0 text-[var(--success)]" aria-hidden="true" />
            ) : (
              <Circle size={16} className="shrink-0 text-[var(--muted-foreground)]" aria-hidden="true" />
            )}
            <span className={step.done ? "text-[var(--muted-foreground)] line-through" : "font-medium"}>
              {index + 1}. {t(LABEL[step.id])}
            </span>
            {step.done ? null : (
              <Link
                href={step.href}
                className={`shrink-0 text-[var(--primary)] hover:underline ${step.id === firstOpen ? "font-medium" : ""}`}
              >
                {t(actionLabel(step))}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
