"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { studentDataPath } from "@/features/admin-data/model";
import { modeLabel } from "@/features/admin-experience/model";
import { intlLocale } from "@/features/student-shell/quota-copy";
import { META_TEXT } from "@/features/wechat/ui";
import { cn } from "@/shared/ui";
import type { ServerMoment, ServerSample } from "./api";
import { clock, percent, programName, routeText, secondsText, size } from "./model";

/* 「现在」、点开的某一刻、卡顿现场，三处共用的几块。 */

export interface Fact {
  label: string;
  value: string;
  note?: string;
  bad?: boolean;
}

/** 几个数排成格子：名字、数、下面一行小字。 */
export function Facts({ items }: { items: readonly Fact[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-4 [@container(min-width:640px)]:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className={META_TEXT}>{item.label}</dt>
          <dd className={cn("text-[14px] font-medium tabular-nums", item.bad ? "text-[var(--destructive)]" : "text-[var(--foreground)]")}>
            {item.value}
          </dd>
          {item.note ? <dd className={cn(META_TEXT, "break-words tabular-nums")}>{item.note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

const share = (part: number | null, whole: number | null) => (part === null || !whole ? null : (part / whole) * 100);

/** 最要紧的四个数：CPU、内存、磁盘、后端停顿。快到头的标红，旁边写着为什么。 */
export function useMainFacts(sample: ServerSample): Fact[] {
  const { t } = useTranslation();
  const memory = share(sample.memory_used, sample.memory_total);
  const diskUsed =
    sample.disk_total === null || sample.disk_free === null ? null : share(sample.disk_total - sample.disk_free, sample.disk_total);
  return [
    {
      label: "CPU",
      value: percent(sample.cpu),
      note: t("this app {{app}}, backend {{backend}}", { app: percent(sample.app_cpu), backend: percent(sample.backend_cpu) }),
      bad: (sample.cpu ?? 0) >= 90,
    },
    {
      label: t("Memory in use"),
      value: percent(memory),
      note: t("{{used}} of {{total}}, this app {{app}}", {
        used: size(sample.memory_used),
        total: size(sample.memory_total),
        app: size(sample.app_memory),
      }),
      bad: (memory ?? 0) >= 90,
    },
    {
      label: t("Disk space"),
      value: t("{{size}} left", { size: size(sample.disk_free) }),
      note: t("{{value}} used, busy {{busy}} of the time", { value: percent(diskUsed), busy: percent(sample.disk_busy) }),
      bad: (diskUsed ?? 0) >= 95,
    },
    {
      label: t("Longest backend stall"),
      value: secondsText(t, sample.lag),
      note: t("{{n}} questions being answered", { n: sample.turns }),
      bad: sample.lag >= 1,
    },
  ];
}

/** 查原因时才看的那些：在排队等什么、换页、被宿主机占走、最慢的接口、线程和连接。 */
function useMoreFacts(sample: ServerSample): Fact[] {
  const { t } = useTranslation();
  const { slowest, longest } = sample;
  const requests = [
    slowest ? `${routeText(t, slowest.route)} · ${t("{{n}} requests", { n: sample.requests })}` : t("no requests"),
    longest ? t("{{n}} still waiting, {{time}} so far: {{route}}", { n: sample.waiting, time: secondsText(t, longest.seconds), route: routeText(t, longest.route) }) : "",
  ];
  return [
    {
      label: t("Slowest request"),
      value: slowest ? secondsText(t, slowest.seconds) : "—",
      note: requests.filter(Boolean).join(" · "),
      bad: Math.max(slowest?.seconds ?? 0, longest?.seconds ?? 0) >= 5,
    },
    {
      label: t("Time spent waiting"),
      value: `CPU ${percent(sample.wait_cpu)}`,
      note: t("memory {{memory}}, disk {{disk}}", { memory: percent(sample.wait_memory), disk: percent(sample.wait_disk) }),
    },
    {
      label: t("Swapped to disk"),
      value: size(sample.swap_used),
      note: t("CPU taken by the cloud host: {{value}}", { value: percent(sample.steal) }),
    },
    {
      label: t("Backend memory"),
      value: size(sample.backend_memory),
      note: t("{{threads}} threads, {{files}} open files and connections, {{sockets}} pages connected", {
        threads: sample.threads ?? "—",
        files: sample.files ?? "—",
        sockets: sample.sockets,
      }),
    },
  ];
}

const HEAD = "mb-1.5 text-[12.5px] font-medium text-[var(--muted-foreground)]";

function Programs({ sample }: { sample: ServerSample }) {
  const { t } = useTranslation();
  if (sample.programs.length === 0) return null;
  // 装在容器里只看得到容器里的程序：整台机器忙、名单上却没有，差的那些单独写一行。
  const seen = sample.programs.reduce((sum, program) => sum + program.cpu, 0) + (sample.steal ?? 0);
  const unseen = Math.max(0, (sample.cpu ?? 0) - seen);
  return (
    <div className="min-w-0">
      <h3 className={HEAD}>{t("Busiest programs")}</h3>
      <table className="w-full text-[13px] tabular-nums text-[var(--foreground)]">
        <thead className="sr-only">
          <tr>
            <th scope="col">{t("Program")}</th>
            <th scope="col">CPU</th>
            <th scope="col">{t("Memory in use")}</th>
          </tr>
        </thead>
        <tbody>
          {sample.programs.map((program) => (
            <tr key={`${program.name}:${program.ours}`}>
              <th scope="row" className="break-all py-1 pr-3 text-left font-normal">
                {programName(t, program)}
                {program.count > 1 ? <span className="text-[var(--muted-foreground)]"> ×{program.count}</span> : null}
                {program.ours ? null : <span className="ml-1.5 text-[12px] text-[var(--muted-foreground)]">{t("not this app")}</span>}
              </th>
              <td className="whitespace-nowrap py-1 text-right">CPU {percent(program.cpu)}</td>
              <td className="whitespace-nowrap py-1 pl-4 text-right">{size(program.memory)}</td>
            </tr>
          ))}
          {unseen >= 10 ? (
            <tr>
              <th scope="row" className="py-1 pr-3 text-left font-normal text-[var(--muted-foreground)]">
                {t("Other programs, not visible from here")}
              </th>
              <td className="whitespace-nowrap py-1 text-right">CPU {percent(unseen)}</td>
              <td className="py-1 pl-4 text-right">—</td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

function QuestionsThen({ questions }: { questions: ServerMoment["questions"] }) {
  const { t, i18n } = useTranslation();
  const locale = intlLocale(i18n.language);
  return (
    <div className="min-w-0">
      <h3 className={HEAD}>{t("Questions being answered at that time")}</h3>
      {questions === null ? <p className={META_TEXT}>{t("Could not be read.")}</p> : null}
      {questions?.length === 0 ? <p className={META_TEXT}>{t("None")}</p> : null}
      <ul className="text-[13px] text-[var(--foreground)]">
        {questions?.map((question) => (
          <li key={`${question.account_id}:${question.started_at}`} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1">
            <span>
              {question.is_admin ? (
                t("Administrator")
              ) : (
                <Link href={studentDataPath(question.account_id)} className="font-medium underline-offset-2 hover:underline [@media(hover:none)]:inline-flex [@media(hover:none)]:min-h-11 [@media(hover:none)]:items-center">
                  {question.username ?? t("Deleted account")}
                </Link>
              )}
              <span className="ml-2 text-[var(--muted-foreground)]">{t(modeLabel(question.mode))}</span>
            </span>
            <span className="tabular-nums text-[var(--muted-foreground)]">
              {question.finished_at
                ? t("{{from}} to {{to}}", {
                    from: clock(question.started_at, locale, "second"),
                    to: clock(question.finished_at, locale, "second"),
                  })
                : t("from {{from}}, not finished", { from: clock(question.started_at, locale, "second") })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 某一刻的全部情况。 */
export function MomentDetails({ moment }: { moment: ServerMoment }) {
  const { t } = useTranslation();
  if (!moment.sample) {
    return (
      <div className="grid gap-4">
        <p className="text-[13px] text-[var(--muted-foreground)]">
          {t("Nothing was recorded at that time. The backend was not running, or the record has expired.")}
        </p>
        <QuestionsThen questions={moment.questions} />
      </div>
    );
  }
  return <SampleDetails sample={moment.sample} questions={moment.questions} />;
}

function SampleDetails({ sample, questions }: { sample: ServerSample; questions: ServerMoment["questions"] }) {
  const main = useMainFacts(sample);
  const more = useMoreFacts(sample);
  return (
    <div className="grid gap-6 [container-type:inline-size]">
      <Facts items={[...main, ...more]} />
      <div className="grid gap-x-8 gap-y-6 [@container(min-width:640px)]:grid-cols-2">
        <Programs sample={sample} />
        <QuestionsThen questions={questions} />
      </div>
    </div>
  );
}
