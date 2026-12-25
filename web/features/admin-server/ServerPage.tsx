"use client";

import { useCallback, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { RangeButtons } from "@/components/admin/RangeButtons";
import { SettingsPageHeader } from "@/components/settings/shared";
import { ExportButton, LoadFailure, RefreshButton } from "@/features/admin-data/parts";
import { useReport } from "@/features/admin-data/use-report";
import { intlLocale } from "@/features/student-shell/quota-copy";
import { META_TEXT } from "@/features/wechat/ui";
import { cn, IconButton, InlineAlert, Skeleton } from "@/shared/ui";
import { downloadServerWorkbook, fetchMoment, fetchServerLoad, type LoadIncident, type LoadPoint, type ServerLoad, type ServerMoment } from "./api";
import { IncidentList } from "./IncidentList";
import { LoadCharts, LoadTable } from "./LoadCharts";
import { clock, hourAround, isRecorded, lengthOf, RANGES, viewFrom, type ServerView } from "./model";
import { MomentDetails } from "./parts";

/** 看着现在的时候，隔这么久自己更新一次。 */
const EVERY = 30_000;

/** 手指点的设备上，小图标按钮不小于 44px。 */
const ICON_BUTTON = "[@media(hover:none)]:h-11 [@media(hover:none)]:w-11";

/** 看哪一段、点开了哪一刻，都记在地址里：刷新、后退、把地址发给别人，看到的是同一处。 */
function useServerView(): [ServerView, (change: Partial<ServerView>) => void] {
  const view = viewFrom(useSearchParams());
  function change(next: Partial<ServerView>) {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries({ ...view, ...next })) {
      if (value) url.searchParams.set(key, String(value));
      else url.searchParams.delete(key);
    }
    window.history.replaceState(null, "", url);
  }
  return [view, change];
}

/** 走势旁边的一栏：平时是现在，点了图上哪一刻就是那一刻。 */
function MomentPanel({ now, view, onClose, onZoom }: { now: ServerMoment | null; view: ServerView; onClose: () => void; onZoom: (at: string) => void }) {
  const { t } = useTranslation();
  if (view.at) return <PickedMoment view={{ ...view, at: view.at }} onClose={onClose} onZoom={onZoom} />;
  // 看着以前的时候不自己更新，「现在」会越来越旧，所以不写。
  if (view.until) return <p className={cn(PANEL, META_TEXT)}>{t("Pick a time on the charts to see what was going on then.")}</p>;
  return <NowPanel now={now} />;
}

const PANEL = "min-w-0 border-t border-border px-4 py-4 sm:px-5 xl:border-l xl:border-t-0";
const PANEL_TITLE = "text-[13.5px] font-semibold tracking-tight text-[var(--foreground)]";

function NowPanel({ now }: { now: ServerMoment | null }) {
  const { t, i18n } = useTranslation();
  if (!now?.sample) return null;
  return (
    <section aria-label={t("Right now")} className={PANEL}>
      <h2 className={PANEL_TITLE}>{t("Right now")}</h2>
      <p className={cn(META_TEXT, "mb-4 tabular-nums")}>
        {t("The last 10 seconds, {{at}}. {{cores}} CPU cores.", {
          at: clock(now.at, intlLocale(i18n.language), "second"),
          cores: now.sample.cores,
        })}
      </p>
      <MomentDetails moment={now} />
    </section>
  );
}

function PickedMoment({ view, onClose, onZoom }: { view: ServerView & { at: string }; onClose: () => void; onZoom: (at: string) => void }) {
  const { t, i18n } = useTranslation();
  const locale = intlLocale(i18n.language);
  const read = useCallback((key: string) => {
    const [at, seconds] = key.split("|");
    return fetchMoment(at, Number(seconds));
  }, []);
  const { data, error, loading, refresh } = useReport(read, `${view.at}|${view.seconds}`);
  const summary = data !== null && data.seconds > 60;
  return (
    <section aria-label={t("What was going on")} className={PANEL} aria-busy={loading || undefined}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className={cn(PANEL_TITLE, "tabular-nums")}>
            {summary
              ? t("{{from}} to {{to}}", { from: clock(data.at, locale, "day"), to: clock(Date.parse(data.at) + data.seconds * 1000, locale, "minute") })
              : clock(data?.at ?? view.at, locale, "full")}
          </h2>
          <p className={META_TEXT}>
            {summary
              ? t("A 5-minute summary: average CPU, and the worst of everything else. The 10-second details are kept for 7 days.")
              : view.seconds > 60
                ? t("The most strained 10 seconds in the time you picked.")
                : t("The 10 seconds before this time.")}
          </p>
          {view.range === "hour" || !data ? null : (
            <button type="button" onClick={() => onZoom(data.at)} className="min-h-11 text-[12.5px] font-medium text-[var(--foreground)] underline underline-offset-2 sm:[@media(hover:hover)]:min-h-8">
              {t("See this hour")}
            </button>
          )}
        </div>
        <IconButton
          size="sm"
          label={t("Close")}
          icon={<X aria-hidden className="h-4 w-4" />}
          onClick={onClose}
          className={cn(ICON_BUTTON, "-mr-2 -mt-1.5")}
        />
      </div>
      {error ? <LoadFailure stale={data !== null} onRetry={refresh} /> : null}
      {!data && loading ? <Skeleton className="h-72 rounded-xl" /> : null}
      {data ? (
        <div className={cn("transition-opacity", loading && "opacity-60")}>
          <MomentDetails moment={data} />
        </div>
      ) : null}
    </section>
  );
}

function Table({ load }: { load: ServerLoad }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <details className="group" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 text-[12.5px] font-medium text-[var(--foreground)] sm:[@media(hover:hover)]:min-h-8 [&::-webkit-details-marker]:hidden">
        {t("View as a table")}
        <ChevronDown aria-hidden className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
      </summary>
      {open ? <LoadTable load={load} /> : null}
    </details>
  );
}

/** 往前、往后挪一段，回到现在。 */
function WindowBar({ load, view, change }: { load: ServerLoad | null; view: ServerView; change: (next: Partial<ServerView>) => void }) {
  const { t, i18n } = useTranslation();
  const locale = intlLocale(i18n.language);
  function move(direction: 1 | -1) {
    if (!load) return;
    // 从地址里的往前后挪，不从屏幕上这份数的：连着点两下，第二下时第一下的数还没到。
    const until = Date.parse(view.until ?? load.end_at) + direction * lengthOf(view.range);
    change({ until: until >= Date.parse(load.generated_at) ? null : new Date(until).toISOString(), at: null, seconds: 0 });
  }
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      <RangeButtons
        options={RANGES.map((range) => ({ value: range.value, label: t(range.label) }))}
        value={view.range}
        onChoose={(range) => change({ range })}
      />
      <div className="flex min-w-0 items-center gap-0.5">
        <IconButton
          size="sm"
          label={t("Earlier")}
          icon={<ChevronLeft aria-hidden className="h-4 w-4" />}
          onClick={() => move(-1)}
          disabled={!load}
          className={cn(ICON_BUTTON, "max-sm:-ml-2.5")}
        />
        <p className="min-w-0 text-[12.5px] tabular-nums text-[var(--foreground)]">
          {load
            ? t("{{from}} to {{to}}", { from: clock(load.start_at, locale, "day"), to: clock(load.end_at, locale, "day") })
            : null}
        </p>
        <IconButton
          size="sm"
          label={t("Later")}
          icon={<ChevronRight aria-hidden className="h-4 w-4" />}
          onClick={() => move(1)}
          disabled={!load || !view.until}
          className={ICON_BUTTON}
        />
        {view.until ? (
          <button
            type="button"
            onClick={() => change({ until: null, at: null, seconds: 0 })}
            className="min-h-11 whitespace-nowrap px-1.5 text-[12.5px] font-medium text-[var(--foreground)] underline underline-offset-2 sm:[@media(hover:hover)]:min-h-8"
          >
            {t("Back to now")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * 管理员页「服务器」：CPU、内存、后端停顿的走势，卡顿时自动留下的现场，点任何一刻看当时在忙什么、谁在提问。
 * 给「线上忽然变卡，过后怎么查」用；只有数字、接口和代码的行号，看不到问了什么。
 */
export function ServerPage() {
  const { t } = useTranslation();
  const [view, change] = useServerView();
  const read = useCallback((key: string) => {
    const [range, until] = key.split("|");
    return fetchServerLoad(range as ServerView["range"], until || null);
  }, []);
  const { data, error, loading, refresh } = useReport(read, `${view.range}|${view.until ?? ""}`, view.until ? 0 : EVERY);
  const [exportFailed, setExportFailed] = useState(false);
  const recorded = data?.points.some(isRecorded);

  function pick(point: LoadPoint) {
    if (data) change({ at: new Date(point.at).toISOString(), seconds: data.step_seconds });
  }
  function look(incident: LoadIncident) {
    const { started_at: at, ended_at: end, kind } = incident;
    change(hourAround(at, end && kind !== "restart" ? (Date.parse(end) - Date.parse(at)) / 1000 : 0));
    document.querySelector("[data-server-charts]")?.scrollIntoView({ block: "start" });
  }

  return (
    <div>
      <SettingsPageHeader
        title={t("Server")}
        description={t("CPU, memory and backend stalls, recorded every 10 seconds, so a slow moment can be looked into afterwards. Only numbers, never what was asked.")}
        actions={
          <>
            <ExportButton download={() => downloadServerWorkbook(view.range, view.until)} onFailed={setExportFailed} />
            <RefreshButton loading={loading} onClick={refresh} />
          </>
        }
      />
      {exportFailed ? (
        <InlineAlert tone="danger" className="mb-4">{t("The Excel file could not be made. Try again in a moment.")}</InlineAlert>
      ) : null}
      {error ? <LoadFailure stale={data !== null} onRetry={refresh} /> : null}
      {data && !data.recording ? (
        <InlineAlert tone="warning" className="mb-4">
          {t("The server is not being recorded right now. It may have just started, or recording is switched off on the server.")}
        </InlineAlert>
      ) : null}
      <WindowBar load={data} view={view} change={change} />
      {!data && loading ? (
        <div role="status" className="grid gap-4">
          <Skeleton className="h-[520px] rounded-2xl" />
          <span className="sr-only">{t("Loading…")}</span>
        </div>
      ) : null}
      {data ? (
        <div className={cn("transition-opacity", (loading || Boolean(error)) && "opacity-60")} aria-busy={loading || undefined}>
          <section data-server-charts aria-label={t("Server charts")} className="mb-4 scroll-mt-4 overflow-hidden rounded-2xl border border-border bg-card">
            <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_350px]">
              {recorded ? (
                <div className="min-w-0 px-3 pb-3 pt-4 sm:px-5">
                  <LoadCharts load={data} picked={view.at ? Date.parse(view.at) : null} onPick={pick} />
                </div>
              ) : (
                <p className={cn(META_TEXT, "px-4 py-16 text-center sm:px-5")}>
                  {data.recording_since ? t("Nothing was recorded in this period.") : t("Nothing has been recorded yet. The first numbers appear about 10 seconds after the backend starts.")}
                </p>
              )}
              <MomentPanel
                now={data.now}
                view={view}
                onClose={() => change({ at: null, seconds: 0 })}
                onZoom={(at) => change(hourAround(at))}
              />
            </div>
            <div className="border-t border-border px-4 py-3 sm:px-5">
              <p className={META_TEXT}>
                {t("Tap any time on the charts to see what was going on. All percentages are of the whole machine. A stall is how long the backend did nothing at all; above 1 second people notice. Details are kept for 7 days, 5-minute summaries for 60 days, stalls and trouble for 90 days.")}
              </p>
              {recorded ? <Table load={data} /> : null}
            </div>
          </section>
          <IncidentList load={data} onLook={look} />
        </div>
      ) : null}
    </div>
  );
}
