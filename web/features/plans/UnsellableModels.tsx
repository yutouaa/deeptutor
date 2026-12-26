"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { META_TEXT, ROW_TEXT, subPanelClass } from "@/components/ui/page-kit";
import { cn } from "@/shared/ui";
import type { AdminPlans } from "./types";

type Unavailable = NonNullable<AdminPlans["unavailable_models"]>[number];

/**
 * 模型目录里有、却没法卖给学生的模型，以及原因。
 *
 * 套餐只能挂有可信计量器的模型。以前这样的模型直接不出现在勾选列表里，管理员只看到「选不到」，
 * 不知道是缺 context_window、地址不是 https 还是推理没关；上线那天最容易卡在这里。
 * 原因是服务端计量器给的英文原话，界面按原话查译文，查不到就原样显示。
 */
export function UnsellableModels({ models, anySellable }: { models: Unavailable[]; anySellable: boolean }) {
  const { t } = useTranslation();

  if (models.length === 0) {
    return anySellable ? null : (
      <p className={ROW_TEXT} role="status">
        {t("No model is set up in the model catalog yet.")}{" "}
        <Link href="/settings/llm" className="underline">{t("Open model settings")}</Link>
      </p>
    );
  }

  const summary = !anySellable
    ? t("None of the catalog models can be sold to students yet")
    : t(models.length === 1 ? "1 catalog model cannot be sold to students yet" : "{{count}} catalog models cannot be sold to students yet", { count: models.length });

  return (
    <details open={!anySellable} className={cn(subPanelClass, "px-3.5 py-3 text-[13px]")}>
      <summary className="cursor-pointer font-medium">{summary}</summary>
      <ul className="mt-3 space-y-3">
        {models.map((model) => (
          <li key={`${model.profile_id}:${model.model_id}`} className="min-w-0 [overflow-wrap:anywhere]">
            <p className="font-medium">
              {model.model_name || model.model || model.model_id}
              {model.profile_name ? <span className="font-normal text-muted-foreground">{` · ${model.profile_name}`}</span> : null}
            </p>
            <p className="mt-0.5 text-muted-foreground">{model.reason ? t(model.reason) : t("No reliable meter is available for this model.")}</p>
          </li>
        ))}
      </ul>
      <p className={cn(META_TEXT, "mt-3")}>
        {t("Fix the cause in the model settings, then reload this page.")}{" "}
        <Link href="/settings/llm" className="underline">{t("Open model settings")}</Link>
      </p>
    </details>
  );
}
