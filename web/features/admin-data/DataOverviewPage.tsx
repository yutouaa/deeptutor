"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SettingsPageHeader } from "@/components/settings/shared";
import { cn, InlineAlert } from "@/shared/ui";
import { downloadWorkbook, fetchDataOverview } from "./api";
import { OVERVIEW_METRICS } from "./model";
import { DataSkeleton, HEADER_BUTTON, LoadFailure, PeriodPicker, RefreshButton, UsageBreakdown, UsageNotes } from "./parts";
import { StudentTable } from "./StudentTable";
import { TrendCard } from "./TrendCard";
import { usePeriod, useReport } from "./use-report";

function ExportButton({ days, onFailed }: { days: number; onFailed: (failed: boolean) => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    onFailed(false);
    try {
      await downloadWorkbook(days);
    } catch {
      onFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const Icon = busy ? Loader2 : Download;
  return (
    <button type="button" onClick={() => void run()} disabled={busy} aria-busy={busy || undefined} className={HEADER_BUTTON}>
      <Icon aria-hidden className={cn("h-3.5 w-3.5", busy && "animate-spin")} />
      {t("Export to Excel")}
    </button>
  );
}

/**
 * 管理员页「数据总览」：每天新增、活跃、提问、Token 和费用的走势，用在了哪儿，每位学生各用了多少。
 * 只有次数、用量和钱，看不到问了什么。
 */
export function DataOverviewPage() {
  const { t } = useTranslation();
  const [days, setDays] = usePeriod();
  const { data, error, loading, refresh } = useReport(fetchDataOverview, days);
  const [exportFailed, setExportFailed] = useState(false);

  return (
    <div>
      <SettingsPageHeader
        title={t("Data overview")}
        description={t("New and active students, questions, tokens and cost, day by day. Only counts are shown, never what was asked.")}
        actions={
          <>
            <ExportButton days={days} onFailed={setExportFailed} />
            <RefreshButton loading={loading} onClick={refresh} />
          </>
        }
      />
      <PeriodPicker days={days} onChoose={setDays} shown={data} />
      {exportFailed ? (
        <InlineAlert tone="danger" className="mb-4">{t("The Excel file could not be made. Try again in a moment.")}</InlineAlert>
      ) : null}
      {error ? <LoadFailure stale={data !== null} onRetry={refresh} /> : null}
      {!data && loading ? <DataSkeleton /> : null}
      {data ? (
        <div className={cn("transition-opacity", (loading || Boolean(error)) && "opacity-60")} aria-busy={loading || undefined}>
          <TrendCard
            metrics={OVERVIEW_METRICS}
            total={data.total}
            previous={data.previous}
            daily={data.daily}
            initial="questions"
          >
            <UsageNotes total={data.total} days={data.days} />
          </TrendCard>
          <UsageBreakdown modes={data.modes} models={data.models} relays={data.relays} />
          <StudentTable report={data} />
        </div>
      ) : null}
    </div>
  );
}
