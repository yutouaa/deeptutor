"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { listUsers, type UserRecord } from "@/lib/admin-api";
import { fetchAdminPlans, fetchDisabledMeters, fetchPendingAttempts } from "@/features/plans/api";
import { SetupChecklist } from "@/features/plans/SetupChecklist";
import { buildSetupSteps, setupComplete, type SetupInput } from "@/features/plans/setup-checklist";
import { AttentionPanel, StudentPlanList } from "@/features/plans/StudentPlansOverview";
import { buildOverviewRows, countOverview } from "@/features/plans/student-plan-state";
import type { PlanSnapshot } from "@/features/plans/types";
import {
  Figures,
  HEADER_BUTTON,
  META_TEXT,
  RefreshButton,
  RetryButton,
  SettingSection,
  SettingsPageHeader,
} from "@/components/ui/page-kit";
import { cn, EmptyState, InlineAlert, Skeleton } from "@/shared/ui";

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
      <SettingsPageHeader
        title={t("Admin overview")}
        description={t("See every student's plan, remaining points and expiry at a glance. What needs action comes first.")}
        actions={
          <>
            <Link href="/admin/users" className={HEADER_BUTTON}>{t("Manage students")}</Link>
            <RefreshButton loading={loading || refreshing} onClick={refresh} />
          </>
        }
      />

      {error ? (
        <InlineAlert tone="danger" className="mb-4" action={<RetryButton onClick={refresh} disabled={refreshing} />}>
          {t("Failed to load users")}
        </InlineAlert>
      ) : null}

      {loading ? (
        <div className="space-y-4" role="status">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
          <span className="sr-only">{t("Loading users…")}</span>
        </div>
      ) : (
        <div className={cn("animate-overlay-in transition-opacity", (refreshing || outdated) && "opacity-60")} aria-busy={refreshing || undefined}>
          {outdated ? <p className={cn(META_TEXT, "mb-2")} role="status">{t("Last confirmed snapshot")}</p> : null}
          <SettingSection title={t("All students")}>
            <Figures
              className="grid-cols-3 pb-4 pt-2"
              items={[
                {
                  label: t("Student users"),
                  value: counts.students,
                  note: counts.disabled ? t("{{count}} disabled", { count: counts.disabled }) : undefined,
                },
                {
                  label: t("Plans in force"),
                  value: plansKnown ? counts.plansInForce : "—",
                  note: plansKnown && counts.withoutPlan ? t("{{count}} without a plan", { count: counts.withoutPlan }) : undefined,
                },
                {
                  label: t("Needs action"),
                  value: plansKnown ? counts.needAction : "—",
                  note: t("No plan, expired, used up, or expiring within 7 days"),
                  bad: plansKnown && counts.needAction > 0,
                },
              ]}
            />
          </SettingSection>

          {setupSteps && !setupComplete(setupSteps) ? <SetupChecklist steps={setupSteps} /> : null}

          <AttentionPanel pending={pending} meters={meters} unreadable={pending === null || meters === null} />

          <SettingSection title={t("Students and plans")}>
            {plansKnown ? null : (
              <p role="status" className={META_TEXT}>{t("Plan information could not be loaded, so only the accounts are shown.")}</p>
            )}
            {rows.length === 0 ? (
              <EmptyState
                compact
                title={t("No student users yet")}
                action={<Link href="/admin/users" className={HEADER_BUTTON}>{t("Open students")}</Link>}
              />
            ) : (
              <StudentPlanList rows={rows} />
            )}
          </SettingSection>
        </div>
      )}
    </div>
  );
}
