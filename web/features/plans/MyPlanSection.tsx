"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui";
import { useAuthStatus } from "@/hooks/useAuthStatus";
import { normalizeLanguage } from "@/i18n/languages";
import { getLocale } from "@/lib/datetime";
import { fetchMyPlan, fetchSettlement, formatPoints } from "./api";
import { PLAN_REFRESH_EVENT } from "./plan-events";
import type { PlanSnapshot, Settlement } from "./types";

export function PlanBalances({ snapshot }: { snapshot: PlanSnapshot }) {
  const { t, i18n } = useTranslation();
  const locale = getLocale(normalizeLanguage(i18n.language));
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const when = (value: string | null) => value ? new Intl.DateTimeFormat(locale, {
    dateStyle: "medium", timeStyle: "short", timeZone: zone,
  }).format(new Date(value)) + ` (${zone})` : "—";
  const points = (value: string | undefined | null) => formatPoints(value, locale);
  return <div className="space-y-4">
    <div className="flex flex-wrap justify-between gap-2 text-sm"><span>{snapshot.plan ? `${snapshot.plan.name} · ${t("Plan level")} ${snapshot.plan.level} · v${snapshot.plan.version}` : t("No active plan")}</span><span>{t("Expires")}: {when(snapshot.expires_at)}</span></div>
    <dl className="grid gap-4 text-sm xl:grid-cols-3">
      <div><dt>{t("Plan total balance")}</dt><dd className="mt-1 break-all text-xl font-semibold tabular-nums">{points(snapshot.base.available_units)}</dd></div>
      <div><dt>{t("Weekly plan allowance")}</dt><dd className="mt-1 break-all text-xl font-semibold tabular-nums">{points(snapshot.week?.remaining_units)} / {points(snapshot.week?.limit_units)}</dd><dd className="mt-1 text-xs text-muted-foreground">{t("Consumed")}: {points(snapshot.week?.consumed_units)}</dd><dd className="mt-1 text-xs text-muted-foreground">{snapshot.status === "active" ? snapshot.next_reset_at ? `${t("Next reset")}: ${when(snapshot.next_reset_at)}` : t("No further reset before this period expires.") : t("No future reset")}</dd></div>
      <div><dt>{t("Add-on balance")}</dt><dd className="mt-1 break-all text-xl font-semibold tabular-nums">{points(snapshot.totals.addon_available_units)}</dd></div>
    </dl>
    <p className="text-sm tabular-nums">{t("Available for admission")}: {points(snapshot.totals.admission_available_units)}</p>
    <details className="rounded-lg border border-border p-3 text-sm"><summary className="cursor-pointer">{t("Reservations and add-on details")}</summary>
      <p className="mt-3 tabular-nums">{t("Reserved")}: {points(snapshot.totals.held_units)} · {t("Pending reconciliation (included in reserved)")}: {points(snapshot.totals.pending_units)}</p>
      <p className="mt-2 tabular-nums">{t("Plan total")}: {t("Consumed")} {points(snapshot.base.consumed_units)} · {t("Reserved")} {points(snapshot.base.reserved_units)} · {t("Expired")} {points(snapshot.base.expired_units)}</p>
      <p className="mt-2 tabular-nums">{t("Weekly plan allowance")}: {t("Reserved")} {points(snapshot.week?.reserved_units)} · {t("Pending reconciliation (included in reserved)")} {points(snapshot.week?.pending_units)}</p>
      {snapshot.addons.map(addon => <div key={addon.grant_id} className="mt-3 border-t border-border pt-3"><p>{addon.name}{" · v"}{addon.version} · {when(addon.expires_at)}</p><p className="tabular-nums">{t("Balance")} {points(addon.available_units)} · {t("Consumed")} {points(addon.consumed_units)} · {t("Reserved")} {points(addon.reserved_units)} · {t("Pending")} {points(addon.pending_units)}</p></div>)}
    </details>
    {snapshot.plan && <details className="rounded-lg border border-border p-3 text-sm"><summary className="cursor-pointer">{t("Plan models and rates")}</summary>{snapshot.plan.models.map(model => <p key={`${model.profile_id}:${model.model_id}`} className="mt-2 break-words [overflow-wrap:anywhere]">{model.label || model.model_id} · {Object.entries(model.rates_units ?? {}).map(([key, value]) => `${t(`Rate: ${key}`)}: ${points(value)}`).join(" / ")} {t("points per million tokens")}</p>)}</details>}
    <p className="text-xs text-muted-foreground">{t("Weekly limits do not issue points. Add-ons do not unlock models or extend the period.")}</p>
    <p className="text-xs text-muted-foreground">{t("Snapshot updated")}: {when(snapshot.updated_at)}</p>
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
  return <section className="mb-8 space-y-4 rounded-xl border border-border p-5" aria-busy={loading}><h2 className="text-lg font-semibold">{t("My plan")}</h2>
    {loading && <p role="status">{t("Loading plan information…")}</p>}
    {error && <div role="alert"><p>{t("Plan information is temporarily unavailable. Please retry.")}</p><Button variant="secondary" size="sm" onClick={() => auth.statusAvailable ? void load() : window.location.reload()}>{t("Retry")}</Button></div>}
    {!loading && !error && snapshot && <><PlanBalances snapshot={snapshot} /><Button variant="secondary" size="sm" onClick={() => void load()}>{t("Refresh")}</Button></>}
    {!snapshot && <p className="tabular-nums">—</p>}
    {error && snapshot && <div className="opacity-70"><p>{t("Last confirmed snapshot")}</p><PlanBalances snapshot={snapshot} /></div>}
  </section>;
}

/** Server snapshots are the sole source of admission balances. */
export function usePlanAdmission() {
  const auth = useAuthStatus();
  const [snapshot, setSnapshot] = useState<PlanSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(true);
  const admin = auth.statusAvailable && (!auth.enabled || auth.isAdmin);
  const load = useCallback(async () => {
    if (auth.loading || !auth.statusAvailable || admin) return;
    setChecking(true);
    try { setSnapshot(await fetchMyPlan()); setFailed(false); }
    catch { setFailed(true); }
    finally { setChecking(false); }
  }, [auth.loading, auth.statusAvailable, admin]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (admin || auth.loading || !auth.statusAvailable) return;
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    window.addEventListener(PLAN_REFRESH_EVENT, refresh);
    const timer = window.setInterval(refresh, 15000);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener(PLAN_REFRESH_EVENT, refresh);
      window.clearInterval(timer);
    };
  }, [admin, auth.loading, auth.statusAvailable, load]);
  const allowed = admin || (!auth.loading && auth.statusAvailable && !checking && !failed && snapshot?.status === "active" && /^\d+$/.test(snapshot.totals.admission_available_units) && BigInt(snapshot.totals.admission_available_units) > BigInt(0));
  return { allowed: !!allowed, snapshot, checking: !admin && (auth.loading || auth.statusAvailable && checking), failed: !auth.statusAvailable || failed, reload: auth.statusAvailable ? load : async () => { window.location.reload(); } };
}

/** Replies and associated calls settle separately from the turn's DONE event. */
export function PlanAdmissionStatus({ operationId, refreshKey = 0, replyComplete = false }: { operationId?: string | null; refreshKey?: number; replyComplete?: boolean }) {
  const { t } = useTranslation();
  const auth = useAuthStatus();
  const admin = auth.statusAvailable && (!auth.enabled || auth.isAdmin);
  const [snapshot, setSnapshot] = useState<PlanSnapshot | null>(null);
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(true);
  const load = useCallback(async () => {
    if (auth.loading || admin) return;
    if (!auth.statusAvailable) { setChecking(false); setFailed(true); return; }
    setChecking(true);
    try {
      const next = await fetchMyPlan(); setSnapshot(next);
      if (operationId) setSettlement(await fetchSettlement(operationId));
      setFailed(false);
    } catch { setFailed(true); } finally { setChecking(false); }
  }, [operationId, auth.loading, auth.statusAvailable, admin]);
  useEffect(() => { setSettlement(null); }, [operationId]);
  useEffect(() => { void load(); }, [load, refreshKey]);
  useEffect(() => {
    if (admin || auth.loading || !auth.statusAvailable || !operationId || settlement?.state === "settled" || settlement?.state === "failed") return;
    const timer = setTimeout(() => { void load(); }, 3000);
    return () => clearTimeout(timer);
  }, [load, operationId, settlement, failed, admin, auth.loading, auth.statusAvailable]);
  if (admin) return null;
  return <div className="space-y-1 text-xs text-muted-foreground" role="status" aria-live="polite">
    {!auth.loading && !auth.statusAvailable && <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>{t("Refresh")}</Button>}
    <p>{auth.loading || auth.statusAvailable && checking ? t("Confirming plan points…") : failed ? t("Plan information is temporarily unavailable. Please retry.") : snapshot?.status === "none" ? t("No active plan. Contact the administrator.") : snapshot?.status === "expired" ? t("Your plan has expired. Unused points expire with the period.") : snapshot && snapshot.totals.admission_available_units === "0" ? t("Admission points are unavailable. Reservations may still be under review.") : t("Current plan models")}</p>
    {settlement?.state === "running" && <p>{t(replyComplete ? "Reply complete; associated calls are settling…" : "Request and associated calls are running…")}</p>}
    {settlement?.state === "pending_reconciliation" && <p>{t("Points for this request are being confirmed.")}</p>}
    {snapshot?.status === "active" && snapshot.totals.admission_available_units === "0" && <p>{t(BigInt(snapshot.base.consumed_units) >= BigInt(snapshot.base.issued_units) ? "Plan total points are exhausted. A weekly reset does not issue points." : snapshot.week && BigInt(snapshot.week.consumed_units) >= BigInt(snapshot.week.limit_units) ? "Weekly plan allowance is exhausted. Add-ons may still be used." : BigInt(snapshot.totals.held_units) > BigInt(0) ? "Admission points are unavailable. Reservations may still be under review." : "Available points cannot cover this request. Contact the administrator.")}</p>}
    {settlement?.state === "failed" && <p>{t("This request failed; confirmed consumed points remain charged.")}</p>}
    {(settlement?.state === "settled" || settlement?.state === "failed") && <p className="tabular-nums">{t("Confirmed points consumed")}: {formatPoints(settlement.consumed_units)}</p>}
    <Link href="/settings/usage" className="underline">{t("View my plan")}</Link>{failed && <button type="button" className="ml-3 underline" onClick={() => void load()}>{t("Retry")}</button>}
  </div>;
}
