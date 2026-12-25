"use client";

// 聊天页只需要下面的 usePlanAdmission 和 PlanAdmissionStatus。「我的套餐」整块和
// 余额明细（PlanBalances）搬到了 MyPlanPanel.tsx，只有设置页和管理后台才会加载它们。
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import Button from "@/shared/ui/Button";
import { useAuthStatus } from "@/hooks/useAuthStatus";
import { fetchMyPlan, fetchSettlement, formatPoints } from "./api";
import { PLAN_REFRESH_EVENT } from "./plan-events";
import type { PlanSnapshot, Settlement } from "./types";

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
export function PlanAdmissionStatus({ operationId, refreshKey = 0, replyComplete = false, className = "" }: { operationId?: string | null; refreshKey?: number; replyComplete?: boolean; /** 放在哪儿就和那儿的字对齐：左右留多少由外面给。 */ className?: string }) {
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
  return <div className={`space-y-1 text-[12.5px] leading-relaxed text-muted-foreground ${className}`} role="status" aria-live="polite">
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
