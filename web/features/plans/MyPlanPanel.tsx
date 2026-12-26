"use client";

// 「我的套餐」整块和余额明细。从 MyPlanSection.tsx 拆出来，让聊天页不必为它们付下载的代价。
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton, HAIRLINE, META_TEXT, RetryButton, SECTION_BODY, SettingSection, subPanelClass } from "@/components/ui/page-kit";
import { cn, InlineAlert, Skeleton } from "@/shared/ui";
import { useAuthStatus } from "@/hooks/useAuthStatus";
import { normalizeLanguage } from "@/i18n/languages";
import { getLocale } from "@/lib/datetime";
import { fetchMyPlan, formatPoints } from "./api";
import type { PlanSnapshot } from "./types";

const FOLD = cn(subPanelClass, "px-3.5 py-3 text-[13px]");

export function PlanBalances({ snapshot }: { snapshot: PlanSnapshot }) {
  const { t, i18n } = useTranslation();
  const locale = getLocale(normalizeLanguage(i18n.language));
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const when = (value: string | null) => value ? new Intl.DateTimeFormat(locale, {
    dateStyle: "medium", timeStyle: "short", timeZone: zone,
  }).format(new Date(value)) + ` (${zone})` : "—";
  const points = (value: string | undefined | null) => formatPoints(value, locale);
  return <div className="space-y-4">
    <div className="flex flex-wrap justify-between gap-2 text-[13px]"><span>{snapshot.plan ? `${snapshot.plan.name} · ${t("Plan level")} ${snapshot.plan.level} · v${snapshot.plan.version}` : t("No active plan")}</span><span>{t("Expires")}: {when(snapshot.expires_at)}</span></div>
    <dl className="grid gap-4 sm:grid-cols-3">
      <div><dt className={META_TEXT}>{t("Plan total balance")}</dt><dd className="break-all text-[14px] font-medium tabular-nums">{points(snapshot.base.available_units)}</dd></div>
      <div><dt className={META_TEXT}>{t("Weekly plan allowance")}</dt><dd className="break-all text-[14px] font-medium tabular-nums">{points(snapshot.week?.remaining_units)} / {points(snapshot.week?.limit_units)}</dd><dd className={META_TEXT}>{t("Consumed")}: {points(snapshot.week?.consumed_units)}</dd><dd className={META_TEXT}>{snapshot.status === "active" ? snapshot.next_reset_at ? `${t("Next reset")}: ${when(snapshot.next_reset_at)}` : t("No further reset before this period expires.") : t("No future reset")}</dd></div>
      <div><dt className={META_TEXT}>{t("Add-on balance")}</dt><dd className="break-all text-[14px] font-medium tabular-nums">{points(snapshot.totals.addon_available_units)}</dd></div>
    </dl>
    <p className="text-[13px] tabular-nums">{t("Available for admission")}: {points(snapshot.totals.admission_available_units)}</p>
    <details className={FOLD}><summary className="cursor-pointer font-medium">{t("Reservations and add-on details")}</summary>
      <p className="mt-3 tabular-nums">{t("Reserved")}: {points(snapshot.totals.held_units)} · {t("Pending reconciliation (included in reserved)")}: {points(snapshot.totals.pending_units)}</p>
      <p className="mt-2 tabular-nums">{t("Plan total")}: {t("Consumed")} {points(snapshot.base.consumed_units)} · {t("Reserved")} {points(snapshot.base.reserved_units)} · {t("Expired")} {points(snapshot.base.expired_units)}</p>
      <p className="mt-2 tabular-nums">{t("Weekly plan allowance")}: {t("Reserved")} {points(snapshot.week?.reserved_units)} · {t("Pending reconciliation (included in reserved)")} {points(snapshot.week?.pending_units)}</p>
      {snapshot.addons.map(addon => <div key={addon.grant_id} className={cn(HAIRLINE, "mt-3 pt-3")}><p>{addon.name}{" · v"}{addon.version} · {when(addon.expires_at)}</p><p className="tabular-nums">{t("Balance")} {points(addon.available_units)} · {t("Consumed")} {points(addon.consumed_units)} · {t("Reserved")} {points(addon.reserved_units)} · {t("Pending")} {points(addon.pending_units)}</p></div>)}
    </details>
    {snapshot.plan && <details className={FOLD}><summary className="cursor-pointer font-medium">{t("Plan models and rates")}</summary>{snapshot.plan.models.map(model => <p key={`${model.profile_id}:${model.model_id}`} className="mt-2 break-words [overflow-wrap:anywhere]">{model.label || model.model_id} · {Object.entries(model.rates_units ?? {}).map(([key, value]) => `${t(`Rate: ${key}`)}: ${points(value)}`).join(" / ")} {t("points per million tokens")}</p>)}</details>}
    <p className={META_TEXT}>{t("Weekly limits do not issue points. Add-ons do not unlock models or extend the period.")}</p>
    <p className={META_TEXT}>{t("Snapshot updated")}: {when(snapshot.updated_at)}</p>
  </div>;
}

export default function MyPlanSection() {
  const { t } = useTranslation();
  const auth = useAuthStatus();
  const admin = auth.statusAvailable && (!auth.enabled || auth.isAdmin);
  const [snapshot, setSnapshot] = useState<PlanSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    if (auth.loading || admin) return;
    if (!auth.statusAvailable) { setLoading(false); setError(true); return; }
    setLoading(true); setError(false);
    try { setSnapshot(await fetchMyPlan()); } catch { setError(true); } finally { setLoading(false); }
  }, [auth.loading, auth.statusAvailable, admin]);
  useEffect(() => { void load(); }, [load]);
  if (admin) return null;
  const retry = () => auth.statusAvailable ? void load() : window.location.reload();
  return <section aria-busy={loading}><SettingSection title={t("My plan")}><div className={cn(SECTION_BODY, "space-y-4")}>
    {loading && !snapshot && <div role="status" className="space-y-3"><Skeleton className="h-5 w-2/3" /><Skeleton className="h-14" /><Skeleton className="h-11" /><span className="sr-only">{t("Loading plan information…")}</span></div>}
    {error && <InlineAlert tone="danger" action={<RetryButton onClick={retry} />}>{t("Plan information is temporarily unavailable. Please retry.")}</InlineAlert>}
    {snapshot && <div className={cn("space-y-4 transition-opacity", (loading || error) && "opacity-60")}>
      {error && <p className={META_TEXT}>{t("Last confirmed snapshot")}</p>}
      <PlanBalances snapshot={snapshot} />
      {!error && <ActionButton variant="secondary" loading={loading} onClick={() => void load()}>{t("Refresh")}</ActionButton>}
    </div>}
  </div></SettingSection></section>;
}
