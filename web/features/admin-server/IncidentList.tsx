"use client";

import { useState } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SettingSection } from "@/components/settings/shared";
import { useReport } from "@/features/admin-data/use-report";
import { intlLocale } from "@/features/student-shell/quota-copy";
import { META_TEXT, ROW_TITLE } from "@/features/wechat/ui";
import { copyText } from "@/lib/clipboard";
import { Button, cn, Skeleton } from "@/shared/ui";
import { fetchIncident, type IncidentScene, type LoadIncident, type ServerLoad } from "./api";
import { causeText, clock, culpritText, kindText, routeText, secondsText, worstText } from "./model";
import { MomentDetails } from "./parts";

function CopyScene({ text }: { text: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const Icon = state === "copied" ? Check : Copy;
  return (
    <Button
      size="sm"
      variant="secondary"
      className="[@media(hover:none)]:min-h-11"
      onClick={() =>
        void copyText(text).then(
          () => setState("copied"),
          () => setState("failed"),
        )
      }
    >
      <Icon aria-hidden className="h-3.5 w-3.5" />
      <span aria-live="polite">
        {state === "copied" ? t("Copied") : state === "failed" ? t("Copy failed") : t("Copy what happened")}
      </span>
    </Button>
  );
}

/** 停在哪一行、谁在等：只有后端停顿那一种才有。 */
function StallDetails({ scene }: { scene: IncidentScene }) {
  const { t } = useTranslation();
  const heading = "text-[12.5px] font-medium text-[var(--muted-foreground)]";
  return (
    <>
      {scene.cpu_seconds !== null ? (
        <p className={META_TEXT}>
          {t("During the longest stall the stuck thread itself used {{cpu}} of CPU; freeing memory took {{gc}}.", {
            cpu: secondsText(t, scene.cpu_seconds),
            gc: secondsText(t, scene.gc_seconds),
          })}
        </p>
      ) : null}
      {scene.stacks.length > 0 ? (
        <div className="grid min-w-0 gap-1.5">
          <h3 className={heading}>{t("Where the code was (the last line is where it stood still)")}</h3>
          {scene.stacks.map((stack, order) => (
            <ol key={order} className="rounded-lg bg-muted/60 px-3 py-2 text-[12px] leading-5 text-[var(--muted-foreground)]">
              {stack.frames.map((frame, line) => (
                <li key={line} className={cn("break-all", line === stack.frames.length - 1 && "font-medium text-[var(--foreground)]")}>
                  {frame}
                </li>
              ))}
            </ol>
          ))}
        </div>
      ) : null}
      {scene.others.length > 0 ? (
        <div className="grid gap-1">
          <h3 className={heading}>{t("Running in other threads")}</h3>
          <ul className="text-[12px] leading-5 text-[var(--foreground)]">
            {scene.others.map((row) => <li key={row} className="break-all">{row}</li>)}
          </ul>
        </div>
      ) : null}
    </>
  );
}

function Scene({ id, onLook }: { id: number; onLook: () => void }) {
  const { t } = useTranslation();
  const { data, error, refresh } = useReport(fetchIncident, id);
  if (!data) {
    return error ? (
      <p className="flex flex-wrap items-center gap-x-3 pb-3 text-[13px] text-[var(--destructive)]" role="alert">
        {t("This record could not be loaded.")}
        <button type="button" onClick={refresh} className="min-h-11 font-medium underline sm:[@media(hover:hover)]:min-h-8">{t("Retry")}</button>
      </p>
    ) : (
      <Skeleton className="mb-4 h-56 rounded-xl" />
    );
  }
  return (
    <div className="grid gap-4 pb-4">
      <StallDetails scene={data} />
      {data.waiting.length > 0 ? (
        <div className="grid gap-1">
          <h3 className="text-[12.5px] font-medium text-[var(--muted-foreground)]">{t("Requests still waiting")}</h3>
          <ul className="text-[12px] leading-5 tabular-nums text-[var(--foreground)]">
            {data.waiting.map((request, order) => (
              <li key={order} className="flex justify-between gap-3">
                <span className="min-w-0 break-all">{routeText(t, request.route)}</span>
                <span className="shrink-0">{secondsText(t, request.seconds)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <MomentDetails moment={data.moment} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <CopyScene text={data.text} />
        <Button size="sm" variant="ghost" className="[@media(hover:none)]:min-h-11" onClick={onLook}>
          {t("See the hour around it")}
        </Button>
        <span className={META_TEXT}>{t("Paste it to whoever is looking into the problem. It has no student names.")}</span>
      </div>
    </div>
  );
}

function IncidentRow({ incident, onLook }: { incident: LoadIncident; onLook: (incident: LoadIncident) => void }) {
  const { t, i18n } = useTranslation();
  const locale = intlLocale(i18n.language);
  const [open, setOpen] = useState(false);
  const quiet = incident.kind === "restart" && incident.cause === "clean";
  const when = clock(incident.started_at, locale, "full");
  return (
    <li className={cn("-mx-2 rounded-xl px-2 transition-colors", open ? "bg-muted/40" : "hover:bg-muted/40")}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 w-full items-start gap-3 rounded-lg py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
      >
        <span aria-hidden className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", quiet ? "bg-[var(--border)]" : incident.ended_at ? "bg-amber-500" : "bg-red-400")} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className={ROW_TITLE}>{kindText(t, incident)}</span>
            <span className="text-[13px] tabular-nums text-[var(--foreground)]">{worstText(t, incident)}</span>
            {incident.ended_at ? null : <span className="text-[12.5px] text-[var(--destructive)]">{t("still going on")}</span>}
          </span>
          <span className="mt-0.5 block text-[13px] leading-relaxed text-[var(--muted-foreground)]">
            {[causeText(t, incident), culpritText(t, incident)].filter(Boolean).map((part) => (
              <span key={part} className="mr-2 break-words">{part}</span>
            ))}
          </span>
          {/* 手机上时间放到最下面一行，把宽度让给原因和代码的位置。 */}
          <span className={cn(META_TEXT, "block tabular-nums sm:hidden")}>{when}</span>
        </span>
        <span className="shrink-0 pt-0.5 text-right text-[12px] leading-5 tabular-nums text-[var(--muted-foreground)] max-sm:hidden">{when}</span>
        <ChevronDown aria-hidden className={cn("mt-1 h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)] transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="sm:pl-5">
          <Scene id={incident.id} onLook={() => onLook(incident)} />
        </div>
      ) : null}
    </li>
  );
}

/** 这段时间里自动留下的现场，最近的在前；点开看停在哪一行、谁在等、当时谁在提问。 */
export function IncidentList({ load, onLook }: { load: ServerLoad; onLook: (incident: LoadIncident) => void }) {
  const { t } = useTranslation();
  const { incidents, incident_count: total } = load;
  return (
    <SettingSection
      title={t("Stalls and trouble")}
      description={t("Kept automatically when the backend stops for more than a second, CPU, memory or disk is nearly full, or the backend restarts.")}
    >
      {incidents.length === 0 ? <p className={cn(META_TEXT, "py-4")}>{t("Nothing in this period")}</p> : null}
      <ul className="pb-2">
        {incidents.map((incident) => <IncidentRow key={incident.id} incident={incident} onLook={onLook} />)}
      </ul>
      {total > incidents.length ? (
        <p className={cn(META_TEXT, "py-3")}>
          {t("Showing the latest {{shown}} of {{total}}. Pick a shorter period, or export to see them all.", { shown: incidents.length, total })}
        </p>
      ) : null}
    </SettingSection>
  );
}
