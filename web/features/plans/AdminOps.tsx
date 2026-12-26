"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, cn, Dialog, EmptyState, Field, InlineAlert, Skeleton, StatusChip } from "@/shared/ui";
import { ActionButton, CHECK_CLASS, Figures, inputClass, META_TEXT, RefreshButton, ROW_TEXT, SECTION_BODY, SECTION_FRAME, selectClass, SettingSection, TABLE_HEAD, TABLE_ROW } from "@/components/ui/page-kit";
import {
  attemptReasonKey, fetchDisabledMeters, fetchPendingAttempts, fetchRelayStatus, fetchUsageAttempts, fetchUsageSummary,
  formatCny, formatPoints, meterReasonHint, planErrorKey, reconcileOperation, resolvePendingAttempt, restoreMeter,
} from "./api";
import { statusLabel, statusTone } from "./attempt-status";
import type {
  DisabledMeter, PendingAction, PendingAttempt, RelayStatus, UsageAttempts, UsageGroupBy, UsageSummary,
} from "./types";

const PAGE = 50;
const time = (value: string | null | undefined) => (value ? new Date(value).toLocaleString() : "—");
const cell = "px-3 py-2.5 align-top first:pl-0 last:pr-0";
/** 名字和模型那几列：窄屏上表格往右滑，也不把名字挤成一字一行。 */
const nameCell = `${cell} min-w-[7rem] [overflow-wrap:anywhere]`;

/** 重新读取时旧数字还在，但变淡：和刚读到的分得开。 */
const dimmed = (busy: boolean) => cn("transition-opacity", busy && "opacity-60");
/** 每个页签最上面：左边一段说明，右边刷新。 */
function PanelIntro({ text, loading, busy, onRefresh }: { text: string; loading: boolean; busy: boolean; onRefresh: () => void }) {
  return <div className="flex flex-wrap items-start justify-between gap-3"><p className={cn(ROW_TEXT, "min-w-0 max-w-2xl flex-1 basis-72")}>{text}</p><RefreshButton loading={loading} disabled={busy} onClick={onRefresh} /></div>;
}

/** `framed`：不在哪张卡片里的表格自己带上卡片的边框。`numbers`：第几列是数，数和表头都靠右。 */
function Table({ columns, numbers = [], busy, framed, children }: { columns: string[]; numbers?: number[]; busy: boolean; framed?: boolean; children: ReactNode }) {
  return <div aria-busy={busy || undefined} className={cn("overflow-x-auto", framed && cn(SECTION_FRAME, "px-4 py-1 md:px-5"), dimmed(busy))}><table className="w-full min-w-[640px] [&_td.tabular-nums]:text-right">
    <thead><tr className={TABLE_HEAD}>{columns.map((column, index) => <th key={column} scope="col" className={cn(cell, "py-2", numbers.includes(index) ? "text-right" : "text-left")}>{column}</th>)}</tr></thead>
    <tbody>{children}</tbody>
  </table></div>;
}

/** A reason code in plain words, with the code itself underneath for anyone checking the logs. */
function ReasonText({ code, hint = false }: { code: string | null | undefined; hint?: boolean }) {
  const { t } = useTranslation();
  if (!code) return <>—</>;
  const key = attemptReasonKey(code);
  if (!key) return <>{code}</>;
  const advice = hint ? meterReasonHint(code) : null;
  return <>{t(key)}{advice && <div className="mt-1 text-xs text-muted-foreground">{t(advice)}</div>}<div className="mt-1 break-all text-xs text-muted-foreground">{code}</div></>;
}

/** 第一次读取时先占住列表的位置，数据到了不会突然冒出来。 */
function ListSkeleton() {
  const { t } = useTranslation();
  return <div role="status" aria-label={t("Loading")}><Skeleton className="h-40 rounded-xl" /></div>;
}

/** 操作的结果写在列表上面；列表长、人停在下面时滚到能看见的位置，和「套餐与加包」页一样。 */
function Messages({ error, notice }: { error: string; notice: string }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error || notice) ref.current?.scrollIntoView?.({ block: "nearest" }); }, [error, notice]);
  if (!error && !notice) return null;
  return <div ref={ref} className="dt-detail-in scroll-mt-4 space-y-4">
    {error && <InlineAlert tone="danger">{t(error)}</InlineAlert>}
    {notice && <InlineAlert tone="success">{notice}</InlineAlert>}
  </div>;
}

/** Shared state for a panel that loads a list and runs one admin action at a time. */
function useLoaded<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(""); // untranslated key; panels render t(error)
  const [loading, setLoading] = useState(false);
  // 正在跑的那个操作（行的 id 或 "dialog"），没有就是空串：转圈只出现在按下去的那个按钮上。
  const [acting, setActing] = useState("");
  // 只认最后一次发出的读取：慢的旧请求晚到，不能盖掉新数据。
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true); setError("");
    try {
      const next = await load();
      if (request === latest.current) setData(next);
    } catch (cause) {
      if (request === latest.current) setError(planErrorKey(cause, "Failed to load"));
    } finally { if (request === latest.current) setLoading(false); }
  }, [load]);
  useEffect(() => { void refresh(); }, [refresh]);
  return { data, error, setError, loading, acting, setActing, busy: loading || !!acting, refresh };
}

function ReasonDialog({ open, title, description, busy, error, onClose, onConfirm, children }: {
  open: boolean; title: string; description: string; busy: boolean;
  /** 没做成的原因（未翻译的键）：弹窗挡着页面，得写在弹窗里才看得见。 */
  error: string;
  onClose: () => void; onConfirm: (reason: string) => void; children?: ReactNode;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState("");
  return <Dialog open={open} title={title} description={description} busy={busy} onClose={onClose}
    footer={<><Button variant="ghost" disabled={busy} onClick={onClose}>{t("Cancel")}</Button><Button disabled={busy || !reason.trim()} loading={busy} onClick={() => onConfirm(reason.trim())}>{t("Confirm")}</Button></>}>
    <div className="space-y-4">{children}<Field label={t("Reason (required)")}><textarea className={inputClass} rows={3} maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} /></Field>{error && <InlineAlert tone="danger" className="dt-detail-in">{t(error)}</InlineAlert>}</div>
  </Dialog>;
}

export function PendingPanel() {
  const { t } = useTranslation();
  const { data, error, setError, loading, acting, setActing, busy, refresh } = useLoaded(fetchPendingAttempts);
  const [notice, setNotice] = useState("");
  const [target, setTarget] = useState<PendingAttempt | null>(null);
  const [action, setAction] = useState<PendingAction>("release");
  const run = async (id: string, work: () => Promise<string>) => {
    setActing(id); setError(""); setNotice("");
    // 没做成就停在这里：重新读取一开始会清掉报错，接着读的话管理员什么也看不到。
    try { setNotice(await work()); setTarget(null); } catch (cause) { setError(planErrorKey(cause)); return; } finally { setActing(""); }
    await refresh();
  };
  const reconcile = (row: PendingAttempt) => run(row.attempt_id, async () => {
    const result = await reconcileOperation(row.operation_id);
    return t(result.state === "pending_reconciliation" ? "No usable server receipt; the attempt is still pending." : "Reconciled with the saved server receipt.");
  });
  const resolve = (reason: string) => target && run("dialog", async () => {
    await resolvePendingAttempt(target.attempt_id, action, reason);
    return t(action === "release" ? "All held points were returned." : "Charged at the reserved upper bound.");
  });
  const choose = (row: PendingAttempt | null) => { setError(""); setTarget(row); };
  return <section className="space-y-4">
    <PanelIntro text={t("Attempts whose final usage is unknown keep their points held. Reconcile with the saved server receipt first; resolve manually only after checking the provider's records.")} loading={loading} busy={busy} onRefresh={() => void refresh()} />
    <Messages error={target ? "" : error} notice={notice} />
    {!data && !error && <ListSkeleton />}
    {data && !data.length ? <EmptyState title={t("No pending attempts")} /> : data && <Table framed busy={loading} numbers={[3]} columns={[t("Student"), t("Model"), t("Pending reason"), t("Held points"), t("Created at"), t("Action")]}>
      {data.map(row => <tr className={TABLE_ROW} key={row.attempt_id}>
        <td className={nameCell}>{row.username ?? row.account_id}</td>
        <td className={`${cell} min-w-[9rem] break-all`}>{row.model_id}<div className="text-xs text-muted-foreground">{row.profile_id} · {row.meter_id}</div><div className="text-xs text-muted-foreground">{row.operation_id}</div></td>
        <td className={cell}><ReasonText code={row.reason} /></td>
        <td className={`${cell} tabular-nums`}>{formatPoints(row.upper_bound_units)}</td>
        <td className={cell}>{time(row.created_at)}</td>
        <td className={`${cell} space-y-2`}>
          <Button size="sm" variant="secondary" className="whitespace-nowrap" disabled={busy} loading={acting === row.attempt_id} onClick={() => void reconcile(row)}>{t("Reconcile with receipt")}</Button>
          <Button size="sm" variant="ghost" className="whitespace-nowrap" disabled={busy} onClick={() => { setAction("release"); choose(row); }}>{t("Resolve manually")}</Button>
        </td>
      </tr>)}
    </Table>}
    <ReasonDialog key={target?.attempt_id ?? ""} open={!!target} busy={busy} error={error} title={t("Resolve pending attempt")} onClose={() => choose(null)} onConfirm={reason => void resolve(reason)}
      description={t("Applies to this one attempt only and is recorded in the reconciliation audit. It cannot be undone.")}>
      {target && <p className="text-sm">{target.username ?? target.account_id} · {target.model_id} · {t("Held points")}: {formatPoints(target.upper_bound_units)}</p>}
      <fieldset className="space-y-2 text-[13px]">
        {(["release", "charge_upper_bound"] as const).map(value => <label key={value} className="flex items-center gap-2">
          <input type="radio" name="pending-action" className={CHECK_CLASS} checked={action === value} onChange={() => setAction(value)} />
          {t(value === "release" ? "Return all held points" : "Charge the reserved upper bound")}
        </label>)}
      </fieldset>
    </ReasonDialog>
  </section>;
}

export function MetersPanel() {
  const { t } = useTranslation();
  const { data, error, setError, loading, setActing, busy, refresh } = useLoaded(fetchDisabledMeters);
  const [target, setTarget] = useState<DisabledMeter | null>(null);
  const [notice, setNotice] = useState("");
  const restore = async (reason: string) => {
    if (!target) return;
    setActing("dialog"); setError(""); setNotice("");
    try { await restoreMeter(target.meter_id, reason); setNotice(t("Meter restored. Students can select this model again.")); setTarget(null); }
    catch (cause) { setError(planErrorKey(cause)); return; } finally { setActing(""); }
    await refresh();
  };
  const choose = (row: DisabledMeter | null) => { setError(""); setTarget(row); };
  return <section className="space-y-4">
    <PanelIntro text={t("A meter is disabled automatically when its usage exceeded the reserved bound or the provider ignored disabled thinking. Students cannot use its model until it is restored.")} loading={loading} busy={busy} onRefresh={() => void refresh()} />
    <Messages error={target ? "" : error} notice={notice} />
    {!data && !error && <ListSkeleton />}
    {data && !data.length ? <EmptyState title={t("No disabled meters")} /> : data && <Table framed busy={loading} columns={[t("Meter"), t("Disabled reason"), t("Action")]}>
      {data.map(row => <tr className={TABLE_ROW} key={row.meter_id}>
        <td className={`${cell} break-all`}>{row.meter_id}</td>
        <td className={cell}><ReasonText code={row.reason} hint /></td>
        <td className={cell}><Button size="sm" variant="secondary" disabled={busy} onClick={() => choose(row)}>{t("Restore")}</Button></td>
      </tr>)}
    </Table>}
    <ReasonDialog key={target?.meter_id ?? ""} open={!!target} busy={busy} error={error} title={t("Restore meter")} onClose={() => choose(null)} onConfirm={reason => void restore(reason)}
      description={target?.meter_id ?? ""} />
  </section>;
}

const localInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const toIso = (value: string) => (value ? new Date(value).toISOString() : undefined);

export function UsagePanel() {
  const { t } = useTranslation();
  const [since, setSince] = useState(() => localInput(new Date(Date.now() - 7 * 86400000)));
  const [until, setUntil] = useState("");
  const [groupBy, setGroupBy] = useState<UsageGroupBy>("account");
  const [filters, setFilters] = useState({ account_id: "", model_id: "", status: "" });
  const [offset, setOffset] = useState(0);
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [options, setOptions] = useState<{ accounts: UsageSummary["groups"]; models: UsageSummary["groups"] }>({ accounts: [], models: [] });
  const [detail, setDetail] = useState<UsageAttempts | null>(null);
  const [relays, setRelays] = useState<RelayStatus[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const unknown = t("Unknown cost");
  // 筛选条件一改就重新读：只认最后一次发出的读取，慢的旧请求晚到不能盖掉新结果。
  const latest = useRef(0);
  const load = useCallback(async () => {
    const request = ++latest.current;
    setBusy(true); setError("");
    const range = { since: toIso(since), until: toIso(until) };
    try {
      const [grouped, accounts, models, attempts, relay] = await Promise.all([
        fetchUsageSummary({ ...range, group_by: groupBy }),
        fetchUsageSummary({ ...range, group_by: "account" }),
        fetchUsageSummary({ ...range, group_by: "model" }),
        fetchUsageAttempts({ ...range, ...filters, offset, limit: PAGE }),
        fetchRelayStatus(),
      ]);
      if (request !== latest.current) return;
      setSummary(grouped); setOptions({ accounts: accounts.groups, models: models.groups }); setDetail(attempts); setRelays(relay);
    } catch (cause) {
      if (request === latest.current) setError(planErrorKey(cause, "Failed to load"));
    } finally { if (request === latest.current) setBusy(false); }
  }, [since, until, groupBy, filters, offset]);
  useEffect(() => { void load(); }, [load]);
  const total = summary?.total;
  const first = !summary && !error;
  const groupLabel = { account: "Student", model: "Model", relay: "Relay" }[groupBy];
  const setFilter = (key: keyof typeof filters, value: string) => { setOffset(0); setFilters(current => ({ ...current, [key]: value })); };
  return <section className="space-y-4">
    {error && <InlineAlert tone="danger">{t(error)}</InlineAlert>}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Field label={t("From")}><input type="datetime-local" className={inputClass} value={since} onChange={event => { setOffset(0); setSince(event.target.value); }} /></Field>
      <Field label={t("To (exclusive)")}><input type="datetime-local" className={inputClass} value={until} onChange={event => { setOffset(0); setUntil(event.target.value); }} /></Field>
      <Field label={t("Group by")}><select className={selectClass} value={groupBy} onChange={event => setGroupBy(event.target.value as UsageGroupBy)}>
        <option value="account">{t("Student")}</option><option value="model">{t("Model")}</option><option value="relay">{t("Relay")}</option>
      </select></Field>
      <div className="flex items-end xl:justify-end"><RefreshButton loading={busy} onClick={() => void load()} /></div>
    </div>
    <SettingSection title={t("Totals")}><div className={cn(SECTION_BODY, "space-y-3")}>
      {first && <div role="status" aria-label={t("Loading")}><Skeleton className="h-11" /></div>}
      {total && <div aria-busy={busy || undefined} className={dimmed(busy)}><Figures className="grid-cols-2 sm:grid-cols-3 xl:grid-cols-6" items={[
        { label: t("Calls"), value: String(total.calls) },
        { label: t("Settled"), value: String(total.settled) },
        { label: t("Released after failure"), value: String(total.released) },
        { label: t("Pending reconciliation"), value: String(total.pending) },
        { label: t("Points consumed"), value: formatPoints(total.consumed_units) },
        { label: t("Cost (CNY)"), value: formatCny(total.cost_cny, unknown) },
      ]} /></div>}
      <p className={META_TEXT}>{t("Cost is converted from consumed points using each attempt's frozen plan prices and conversion rate. It is not the relay's actual bill, and attempts charged manually at the upper bound read high. It is Unknown when any attempt lacks a conversion; pending attempts are not included.")}</p>
      {total && total.waived > 0 && <p className={META_TEXT}>{t("{{count}} calls were dropped when switching relays. Students were not charged for them; their real cost is in the cost above when the relay reported it.", { count: total.waived })}{total.waived_unknown > 0 && ` ${t("The usage of {{count}} of them never came back, so their cost is unknown and not included.", { count: total.waived_unknown })}`}</p>}
    </div></SettingSection>
    {first && <Skeleton className="h-40 rounded-xl" />}
    {summary && <Table framed busy={busy} numbers={[1, 2, 3, 4, 5, 6, 7, 8, 9]} columns={[t(groupLabel), t("Calls"), t("Settled"), t("Released after failure"), t("Pending reconciliation"), t("Running"), t("Input tokens"), t("Output tokens"), t("Points consumed"), t("Cost (CNY)")]}>
      {summary.groups.map(group => <tr className={TABLE_ROW} key={group.key}>
        <td className={nameCell}>{group.label ?? group.key}</td>
        {[group.calls, group.settled, group.released, group.pending, group.running, group.input_tokens, group.output_tokens].map((value, index) => <td key={index} className={`${cell} tabular-nums`}>{value?.toLocaleString() ?? "—"}</td>)}
        <td className={`${cell} tabular-nums`}>{formatPoints(group.consumed_units)}</td>
        <td className={`${cell} tabular-nums`}>{formatCny(group.cost_cny, unknown)}</td>
      </tr>)}
    </Table>}
    <SettingSection title={t("Call details")}><div className={cn(SECTION_BODY, "space-y-3")}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t("Student")}><select className={selectClass} value={filters.account_id} onChange={event => setFilter("account_id", event.target.value)}><option value="">{t("All")}</option>{options.accounts.map(item => <option key={item.key} value={item.key}>{item.label ?? item.key}</option>)}</select></Field>
        <Field label={t("Model")}><select className={selectClass} value={filters.model_id} onChange={event => setFilter("model_id", event.target.value)}><option value="">{t("All")}</option>{options.models.map(item => <option key={item.key} value={item.key}>{item.label ?? item.key}</option>)}</select></Field>
        <Field label={t("Status")}><select className={selectClass} value={filters.status} onChange={event => setFilter("status", event.target.value)}><option value="">{t("All")}</option>{(["settled", "released", "pending_reconciliation", "dispatching"] as const).map(value => <option key={value} value={value}>{t(statusLabel[value])}</option>)}</select></Field>
      </div>
      {first && <Skeleton className="h-64 rounded-xl" />}
      {detail && <Table busy={busy} numbers={[4, 5, 6, 7, 8]} columns={[t("Time"), t("Student"), t("Model"), t("Status"), t("Input tokens"), t("Output tokens"), t("Held points"), t("Points consumed"), t("Cost (CNY)")]}>
        {detail.items.map(item => <tr className={TABLE_ROW} key={item.attempt_id}>
          <td className={`${cell} whitespace-nowrap`}>{time(item.created_at)}</td>
          <td className={nameCell}>{item.username ?? item.account_id}</td>
          <td className={nameCell}>{item.model_name}<div className="text-xs text-muted-foreground">{item.relay_name}</div></td>
          <td className={`${cell} min-w-[6rem]`}><StatusChip className="whitespace-nowrap" tone={statusTone[item.status]}>{t(statusLabel[item.status])}</StatusChip>{item.manual_action && <div className="mt-1 text-xs text-muted-foreground">{t("Resolved manually")}</div>}{item.waived && <div className="mt-1 text-xs text-muted-foreground">{t("Switched to another relay; the student was not charged")}</div>}{item.pending_reason && <div className="mt-1 text-xs text-muted-foreground"><ReasonText code={item.pending_reason} /></div>}</td>
          <td className={`${cell} tabular-nums`}>{item.input_tokens?.toLocaleString() ?? "—"}</td>
          <td className={`${cell} tabular-nums`}>{item.output_tokens?.toLocaleString() ?? "—"}</td>
          <td className={`${cell} tabular-nums`}>{formatPoints(item.upper_bound_units)}</td>
          <td className={`${cell} tabular-nums`}>{formatPoints(item.consumed_units)}</td>
          <td className={`${cell} tabular-nums`}>{formatCny(item.cost_cny, unknown)}</td>
        </tr>)}
      </Table>}
      {detail && <div className="flex items-center gap-3 text-[13px]">
        <Button size="sm" variant="secondary" disabled={busy || offset === 0} onClick={() => setOffset(Math.max(offset - PAGE, 0))}>{t("Previous page")}</Button>
        <span className="tabular-nums">{detail.total ? `${offset + 1}–${Math.min(offset + PAGE, detail.total)} / ${detail.total}` : "0"}</span>
        <Button size="sm" variant="secondary" disabled={busy || offset + PAGE >= detail.total} onClick={() => setOffset(offset + PAGE)}>{t("Next page")}</Button>
      </div>}
    </div></SettingSection>
    <SettingSection title={t("Relay status")} description={t("Read from this backend process's memory: cleared on restart and accurate only with a single process.")}><div className={SECTION_BODY}>
      {first && <Skeleton className="h-28 rounded-xl" />}
      {relays && !relays.length ? <EmptyState title={t("No relay calls since the last restart")} /> : relays && <Table busy={busy} numbers={[2, 4, 5]} columns={[t("Relay"), t("Model"), t("Balance"), t("Availability"), t("Average time"), t("Failures in a row")]}>
        {relays.map(row => <tr className={TABLE_ROW} key={`${row.profile_id}:${row.model_id}`}>
          <td className={nameCell}>{row.relay_name}</td>
          <td className={nameCell}>{row.model_name}</td>
          <td className={`${cell} tabular-nums`}>{row.balance_ratio == null ? "—" : `${Math.round(row.balance_ratio * 100)}%`}</td>
          <td className={cell}>{row.unavailable_seconds > 0
            ? <StatusChip tone="warning">{t(`Relay paused: ${row.unavailable_reason ?? "unknown"}`)} · {Math.ceil(row.unavailable_seconds)}s</StatusChip>
            : <StatusChip className="whitespace-nowrap" tone="success">{t("Available")}</StatusChip>}</td>
          <td className={`${cell} tabular-nums`}>{row.average_seconds == null ? "—" : `${row.average_seconds.toFixed(1)}s (${row.samples})`}</td>
          <td className={`${cell} tabular-nums`}>{row.consecutive_failures}</td>
        </tr>)}
      </Table>}
    </div></SettingSection>
  </section>;
}
