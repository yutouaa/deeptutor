"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { listUsers, type UserRecord } from "@/lib/admin-api";
import { fetchAdminPlans, fetchDisabledMeters, fetchPendingAttempts } from "@/features/plans/api";
import { SetupChecklist } from "@/features/plans/SetupChecklist";
import { buildSetupSteps, setupComplete, type SetupInput } from "@/features/plans/setup-checklist";
import { AttentionPanel, StudentPlanList } from "@/features/plans/StudentPlansOverview";
import { buildOverviewRows, countOverview } from "@/features/plans/student-plan-state";
import type { PlanSnapshot } from "@/features/plans/types";
import { cn, Skeleton } from "@/shared/ui";

function Tile({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 md:p-5">
      <p className="text-xs text-[var(--muted-foreground)] md:text-sm">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums md:mt-2 md:text-3xl">{value}</p>
      {note ? <p className="mt-1 text-xs text-[var(--muted-foreground)]">{note}</p> : null}
    </div>
  );
}

/** 总览要的四份数据，各读各的：其中一份读不到，不影响其余部分显示。 */
interface OverviewData {
  users: UserRecord[];
  usersFailed: boolean;
  /** 套餐没读到为 null。 */
  snapshots: Map<string, PlanSnapshot> | null;
  /** 上线前清单要用的几个数；套餐没读到为 null。 */
  setup: Pick<SetupInput, "sellableModels" | "unsellableModels" | "templates"> | null;
  /** 待核对的扣点条数；没读到为 null。 */
  pending: number | null;
  /** 被自动停用的计量器数；没读到为 null。 */
  meters: number | null;
}

async function fetchOverview(): Promise<OverviewData> {
  const [usersResult, plansResult, pendingResult, metersResult] = await Promise.allSettled([
    listUsers(),
    fetchAdminPlans(),
    fetchPendingAttempts(),
    fetchDisabledMeters(),
  ]);
  return {
    users: usersResult.status === "fulfilled" ? usersResult.value : [],
    usersFailed: usersResult.status !== "fulfilled",
    snapshots:
      plansResult.status === "fulfilled"
        ? new Map(plansResult.value.accounts.map((account) => [account.account_id, account.snapshot]))
        : null,
    setup:
      plansResult.status === "fulfilled"
        ? {
            sellableModels: plansResult.value.models.length,
            unsellableModels: plansResult.value.unavailable_models?.length ?? 0,
            templates: plansResult.value.templates,
          }
        : null,
    pending: pendingResult.status === "fulfilled" ? pendingResult.value.length : null,
    meters: metersResult.status === "fulfilled" ? metersResult.value.length : null,
  };
}

export default function AdminOverviewPage() {
  const { t } = useTranslation();
  // null 表示还没有任何数据（首次进来）；刷新时旧内容留着、变淡，不整页清空。
  const [data, setData] = useState<OverviewData | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void fetchOverview().then((next) => {
      if (live) setData(next);
    });
    return () => {
      live = false;
    };
  }, []);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void fetchOverview().then((next) => {
      // 这次没读到学生名单：留着上次的整份数据并标明是上次的，不拿空名单盖掉它。
      setData((current) => (next.usersFailed && current && !current.usersFailed ? current : next));
      setRefreshFailed(next.usersFailed);
      setRefreshing(false);
    });
  }, []);

  const loading = data === null;
  const users = data?.users;
  const snapshots = data?.snapshots ?? null;
  const pending = data?.pending ?? null;
  const meters = data?.meters ?? null;
  const error = refreshFailed || (data?.usersFailed ?? false);
  // 屏幕上的数字是上次读到的，不是现在的。
  const outdated = refreshFailed && data !== null && !data.usersFailed;

  const rows = useMemo(
    () => buildOverviewRows((users ?? []).filter((user) => user.role !== "admin"), snapshots),
    [users, snapshots],
  );
  const counts = useMemo(() => countOverview(rows), [rows]);
  const plansKnown = snapshots !== null;
  const setup = data?.setup ?? null;
  const setupSteps = useMemo(
    () =>
      setup
        ? buildSetupSteps({ ...setup, students: counts.students - counts.disabled, plansInForce: counts.plansInForce })
        : null,
    [setup, counts],
  );

  return (
    <div>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3 md:mb-8">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-[var(--muted-foreground)]">{t("Administrator")}</p>
          <h1 className="mt-2 font-serif text-2xl font-semibold tracking-tight md:text-3xl">{t("Admin overview")}</h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("See every student's plan, remaining points and expiry at a glance. What needs action comes first.")}</p>
        </div>
        <button type="button" onClick={refresh} disabled={loading || refreshing} className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--muted-foreground)] hover:bg-[var(--card)] hover:text-[var(--foreground)] disabled:opacity-50">
          <RefreshCw size={15} className={loading || refreshing ? "animate-spin" : ""} />{t("Refresh")}
        </button>
      </header>

      {error ? (
        <div className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-[var(--destructive)]" role="alert">
          <span>{t("Failed to load users")}</span>
          <button type="button" onClick={refresh} disabled={refreshing} className="shrink-0 font-medium underline disabled:opacity-50">{t("Retry")}</button>
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-6" role="status">
          <div className="grid grid-cols-3 gap-2 md:gap-4">
            {[0, 1, 2].map((tile) => (
              <Skeleton key={tile} className="h-32 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-12 rounded-2xl" />
          <div className="grid gap-3 sm:grid-cols-2">
            {[0, 1, 2, 3].map((card) => (
              <Skeleton key={card} className="h-40 rounded-2xl" />
            ))}
          </div>
          <span className="sr-only">{t("Loading users…")}</span>
        </div>
      ) : (
        <div className={cn("animate-overlay-in space-y-6 transition-opacity", (refreshing || outdated) && "opacity-60")} aria-busy={refreshing || undefined}>
          {outdated ? <p className="text-sm text-[var(--muted-foreground)]" role="status">{t("Last confirmed snapshot")}</p> : null}
          <section className="grid grid-cols-3 gap-2 md:gap-4" aria-label={t("Admin overview")}>
            <Tile
              label={t("Student users")}
              value={counts.students}
              note={counts.disabled ? t("{{count}} disabled", { count: counts.disabled }) : undefined}
            />
            <Tile
              label={t("Plans in force")}
              value={plansKnown ? counts.plansInForce : "—"}
              note={plansKnown && counts.withoutPlan ? t("{{count}} without a plan", { count: counts.withoutPlan }) : undefined}
            />
            <Tile
              label={t("Needs action")}
              value={plansKnown ? counts.needAction : "—"}
              note={t("No plan, expired, used up, or expiring within 7 days")}
            />
          </section>

          {setupSteps && !setupComplete(setupSteps) ? <SetupChecklist steps={setupSteps} /> : null}

          <AttentionPanel pending={pending} meters={meters} unreadable={pending === null || meters === null} />

          <section>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
              <div>
                <h2 className="font-serif text-xl font-semibold">{t("Students and plans")}</h2>
                {plansKnown ? null : (
                  <p className="mt-1 text-sm text-[var(--muted-foreground)]" role="status">{t("Plan information could not be loaded, so only the accounts are shown.")}</p>
                )}
              </div>
              <Link href="/admin/users" className="inline-flex items-center text-sm font-medium text-[var(--primary)] hover:underline [@media(hover:none)]:-my-3 [@media(hover:none)]:min-h-11">{t("Manage students")}</Link>
            </div>
            {rows.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[var(--border)] px-4 py-8 text-center text-sm text-[var(--muted-foreground)]">{t("No student users yet")}</p>
            ) : (
              <StudentPlanList rows={rows} />
            )}
          </section>
        </div>
      )}
    </div>
  );
}
