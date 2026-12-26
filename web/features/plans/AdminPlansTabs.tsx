"use client";

import { Suspense, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { SettingsPageHeader } from "@/components/ui/page-kit";
import { cn, Skeleton } from "@/shared/ui";
import { MetersPanel, PendingPanel, UsagePanel } from "./AdminOps";
import PlansWorkspace from "./PlansWorkspace";

const TABS = [
  ["plans", "Plans and add-ons"],
  ["pending", "Pending reconciliation"],
  ["meters", "Disabled meters"],
  ["usage", "Usage and cost"],
] as const;
type Tab = (typeof TABS)[number][0];

/** Panels stay mounted once opened, so an unsaved plan draft survives switching tabs. */
function PlansTabs() {
  const { t } = useTranslation();
  // 后台首页的提醒会带 ?tab=pending / meters 直接跳到对应的页签；没带或不认识就停在「套餐与加包」。
  const wanted = useSearchParams()?.get("tab");
  const initial: Tab = TABS.find(([id]) => id === wanted)?.[0] ?? "plans";
  const [tab, setTab] = useState<Tab>(initial);
  const [opened, setOpened] = useState<Set<Tab>>(() => new Set<Tab>([initial]));
  const open = (next: Tab) => { setTab(next); setOpened(current => new Set(current).add(next)); };
  const panels: Record<Tab, () => ReactNode> = {
    plans: () => <PlansWorkspace />, pending: () => <PendingPanel />, meters: () => <MetersPanel />, usage: () => <UsagePanel />,
  };
  return <div>
    <SettingsPageHeader title={t("Plans and add-ons")} description={t("Manage saved templates and record approved offline activations.")} />
    <div role="tablist" aria-label={t("Plan administration")} className="mb-5 flex flex-wrap gap-1 border-b border-border">
      {TABS.map(([id, label]) => <button key={id} id={`plans-tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls={`plans-panel-${id}`}
        className={cn("-mb-px border-b-2 px-3 pb-2.5 pt-2 text-[12.5px] transition-colors [@media(hover:none)]:min-h-11", tab === id ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
        onClick={() => open(id)}>{t(label)}</button>)}
    </div>
    {TABS.map(([id]) => opened.has(id) && <div key={id} id={`plans-panel-${id}`} role="tabpanel" aria-labelledby={`plans-tab-${id}`} hidden={tab !== id}>{panels[id]()}</div>)}
  </div>;
}

/** 读地址里的 ?tab= 要放在 Suspense 里，否则整页没法预渲染（Next 的要求）。 */
export default function AdminPlansTabs() {
  const { t } = useTranslation();
  return (
    <Suspense fallback={<div role="status" aria-label={t("Loading admin workspace")} className="space-y-4"><Skeleton className="h-12 w-72 max-w-full" /><Skeleton className="h-80 rounded-xl" /></div>}>
      <PlansTabs />
    </Suspense>
  );
}
