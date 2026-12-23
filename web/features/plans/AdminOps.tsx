"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, Dialog, EmptyState, Field, InlineAlert, StatusChip } from "@/shared/ui";
import type { StatusTone } from "@/shared/ui";
import { inputClass, selectClass } from "@/components/settings/shared";
import {
  attemptReasonKey, fetchDisabledMeters, fetchPendingAttempts, fetchRelayStatus, fetchUsageAttempts, fetchUsageSummary,
  formatCny, formatPoints, meterReasonHint, planErrorKey, reconcileOperation, resolvePendingAttempt, restoreMeter,
} from "./api";
import type {
  AttemptStatus, DisabledMeter, PendingAction, PendingAttempt, RelayStatus, UsageAttempts, UsageGroupBy, UsageSummary,
} from "./types";

const PAGE = 50;
const time = (value: string | null | undefined) => (value ? new Date(value).toLocaleString() : "—");
const cell = "px-3 py-2 align-top";
const head = "px-3 py-2 text-left font-medium text-muted-foreground";

function Table({ columns, children }: { columns: string[]; children: ReactNode }) {
  return <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full min-w-[640px] text-sm">
    <thead className="border-b border-border"><tr>{columns.map(column => <th key={column} className={head}>{column}</th>)}</tr></thead>
    <tbody className="divide-y divide-border">{children}</tbody>
  </table></div>;
}

/** A reason code in plain words, with the code itself underneath for anyone checking the logs. */
function ReasonText({ code, hint = false }: { code: string | null | undefined; hint?: boolean }) {
  const { t } = useTranslation();
  if (!code) return <>—</>;
  const key = attemptReasonKey(code);
  if (!key) return <>{code}</>;
  const advice = hint ? meterReasonHint(code) : null;
  return <>{t(key)}{advice && <div className="mt-1 text-xs text-muted-foreground">{t(advice)}</div>}<div className="mt-1 break-all font-mono text-xs text-muted-foreground">{code}</div></>;
}

/** Shared state for a panel that loads a list and runs one admin action at a time. */
function useLoaded<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(""); // untranslated key; panels render t(error)
  const [busy, setBusy] = useState(false);
  // 只认最后一次发出的读取：慢的旧请求晚到，不能盖掉新数据。
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++latest.current;
    setBusy(true); setError("");
    try {
      const next = await load();
      if (request === latest.current) setData(next);
    } catch (cause) {
      if (request === latest.current) setError(planErrorKey(cause, "Failed to load"));
    } finally { if (request === latest.current) setBusy(false); }
  }, [load]);
  useEffect(() => { void refresh(); }, [refresh]);
  return { data, error, setError, busy, setBusy, refresh };
}

function ReasonDialog({ open, title, description, busy, onClose, onConfirm, children }: {
  open: boolean; title: string; description: string; busy: boolean;
  onClose: () => void; onConfirm: (reason: string) => void; children?: ReactNode;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState("");
  return <Dialog open={open} title={title} description={description} busy={busy} onClose={onClose}
    footer={<><Button variant="secondary" disabled={busy} onClick={onClose}>{t("Cancel")}</Button><Button disabled={busy || !reason.trim()} onClick={() => onConfirm(reason.trim())}>{t("Confirm")}</Button></>}>
    <div className="space-y-4">{children}<Field label={t("Reason (required)")}><textarea className={inputClass} rows={3} maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} /></Field></div>
  </Dialog>;
}

export function PendingPanel() {
  const { t } = useTranslation();
  const { data, error, setError, busy, setBusy, refresh } = useLoaded(fetchPendingAttempts);
  const [notice, setNotice] = useState("");
  const [target, setTarget] = useState<PendingAttempt | null>(null);
  const [action, setAction] = useState<PendingAction>("release");
  const run = async (work: () => Promise<string>) => {
    setBusy(true); setError(""); setNotice("");
    try { setNotice(await work()); setTarget(null); } catch (cause) { setError(planErrorKey(cause)); } finally { setBusy(false); }
    await refresh();
  };
  const reconcile = (row: PendingAttempt) => run(async () => {
    const result = await reconcileOperation(row.operation_id);
    return t(result.state === "pending_reconciliation" ? "No usable server receipt; the attempt is still pending." : "Reconciled with the saved server receipt.");
  });
  const resolve = (reason: string) => target && run(async () => {
    await resolvePendingAttempt(target.attempt_id, action, reason);
    return t(action === "release" ? "All held points were returned." : "Charged at the reserved upper bound.");
  });
  return <section className="space-y-4">
    <p className="text-sm text-muted-foreground">{t("Attempts whose final usage is unknown keep their points held. Reconcile with the saved server receipt first; resolve manually only after checking the provider's records.")}</p>
    {error && <InlineAlert tone="danger">{t(error)}</InlineAlert>}
    {notice && <InlineAlert tone="success">{notice}</InlineAlert>}
    <Button variant="secondary" size="sm" disabled={busy} onClick={() => void refresh()}>{t("Refresh")}</Button>
    {data && !data.length ? <EmptyState title={t("No pending attempts")} /> : data && <Table columns={[t("Student"), t("Model"), t("Pending reason"), t("Held points"), t("Created at"), t("Operation"), t("Action")]}>
      {data.map(row => <tr key={row.attempt_id}>
        <td className={cell}>{row.username ?? row.account_id}</td>
        <td className={`${cell} break-all`}>{row.model_id}<div className="text-xs text-muted-foreground">{row.profile_id} · {row.meter_id}</div></td>
        <td className={cell}><ReasonText code={row.reason} /></td>
        <td className={`${cell} tabular-nums`}>{formatPoints(row.upper_bound_units)}</td>
        <td className={cell}>{time(row.created_at)}</td>
        <td className={`${cell} break-all font-mono text-xs`}>{row.operation_id}</td>
        <td className={`${cell} space-y-2`}>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void reconcile(row)}>{t("Reconcile with receipt")}</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setAction("release"); setTarget(row); }}>{t("Resolve manually")}</Button>
        </td>
      </tr>)}
    </Table>}
    <ReasonDialog key={target?.attempt_id ?? ""} open={!!target} busy={busy} title={t("Resolve pending attempt")} onClose={() => setTarget(null)} onConfirm={reason => void resolve(reason)}
      description={t("Applies to this one attempt only and is recorded in the reconciliation audit. It cannot be undone.")}>
      {target && <p className="text-sm">{target.username ?? target.account_id} · {target.model_id} · {t("Held points")}: {formatPoints(target.upper_bound_units)}</p>}
      <fieldset className="space-y-2 text-sm">
        {(["release", "charge_upper_bound"] as const).map(value => <label key={value} className="flex items-center gap-2">
          <input type="radio" name="pending-action" checked={action === value} onChange={() => setAction(value)} />
          {t(value === "release" ? "Return all held points" : "Charge the reserved upper bound")}
        </label>)}
      </fieldset>
    </ReasonDialog>
  </section>;
}

export function MetersPanel() {
  const { t } = useTranslation();
  const { data, error, setError, busy, setBusy, refresh } = useLoaded(fetchDisabledMeters);
  const [target, setTarget] = useState<DisabledMeter | null>(null);
  const [notice, setNotice] = useState("");
  const restore = async (reason: string) => {
    if (!target) return;
    setBusy(true); setError(""); setNotice("");
    try { await restoreMeter(target.meter_id, reason); setNotice(t("Meter restored. Students can select this model again.")); setTarget(null); }
    catch (cause) { setError(planErrorKey(cause)); } finally { setBusy(false); }
    await refresh();
  };
  return <section className="space-y-4">
    <p className="text-sm text-muted-foreground">{t("A meter is disabled automatically when its usage exceeded the reserved bound or the provider ignored disabled thinking. Students cannot use its model until it is restored.")}</p>
    {error && <InlineAlert tone="danger">{t(error)}</InlineAlert>}
    {notice && <InlineAlert tone="success">{notice}</InlineAlert>}
    {data && !data.length ? <EmptyState title={t("No disabled meters")} /> : data && <Table columns={[t("Meter"), t("Disabled reason"), t("Action")]}>
      {data.map(row => <tr key={row.meter_id}>
        <td className={`${cell} break-all font-mono text-xs`}>{row.meter_id}</td>
        <td className={cell}><ReasonText code={row.reason} hint /></td>
        <td className={cell}><Button size="sm" variant="secondary" disabled={busy} onClick={() => setTarget(row)}>{t("Restore")}</Button></td>
      </tr>)}
    </Table>}
    <ReasonDialog key={target?.meter_id ?? ""} open={!!target} busy={busy} title={t("Restore meter")} onClose={() => setTarget(null)} onConfirm={reason => void restore(reason)}
      description={target?.meter_id ?? ""} />
  </section>;
}

const statusTone: Record<AttemptStatus, StatusTone> = {
  reserved: "info", dispatching: "info", pending_reconciliation: "warning", settled: "success", released: "neutral",
};
const statusLabel: Record<AttemptStatus, string> = {
  reserved: "Running", dispatching: "Running", pending_reconciliation: "Pending reconciliation", settled: "Settled", released: "Released",
};
const localInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const toIso = (value: string) => (value ? new Date(value).toISOString() : undefined);

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-border p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{value}</p></div>;
}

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
  const groupLabel = { account: "Student", model: "Model", relay: "Relay" }[groupBy];
  const setFilter = (key: keyof typeof filters, value: string) => { setOffset(0); setFilters(current => ({ ...current, [key]: value })); };
  return <section className="space-y-6">
    {error && <InlineAlert tone="danger">{t(error)}</InlineAlert>}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Field label={t("From")}><input type="datetime-local" className={inputClass} value={since} onChange={event => { setOffset(0); setSince(event.target.value); }} /></Field>
      <Field label={t("To (exclusive)")}><input type="datetime-local" className={inputClass} value={until} onChange={event => { setOffset(0); setUntil(event.target.value); }} /></Field>
      <Field label={t("Group by")}><select className={selectClass} value={groupBy} onChange={event => setGroupBy(event.target.value as UsageGroupBy)}>
        <option value="account">{t("Student")}</option><option value="model">{t("Model")}</option><option value="relay">{t("Relay")}</option>
      </select></Field>
      <div className="flex items-end"><Button variant="secondary" disabled={busy} onClick={() => void load()}>{t("Refresh")}</Button></div>
    </div>
    {total && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <Stat label={t("Calls")} value={String(total.calls)} />
      <Stat label={t("Settled")} value={String(total.settled)} />
      <Stat label={t("Released after failure")} value={String(total.released)} />
      <Stat label={t("Pending reconciliation")} value={String(total.pending)} />
      <Stat label={t("Points consumed")} value={formatPoints(total.consumed_units)} />
      <Stat label={t("Cost (CNY)")} value={formatCny(total.cost_cny, unknown)} />
    </div>}
    <p className="text-xs text-muted-foreground">{t("Cost is converted from consumed points using each attempt's frozen plan prices and conversion rate. It is not the relay's actual bill, and attempts charged manually at the upper bound read high. It is Unknown when any attempt lacks a conversion; pending attempts are not included.")}</p>
    {total && total.waived > 0 && <p className="text-xs text-muted-foreground">{t("{{count}} calls were dropped when switching relays. Students were not charged for them; their real cost is in the cost above when the relay reported it.", { count: total.waived })}{total.waived_unknown > 0 && ` ${t("The usage of {{count}} of them never came back, so their cost is unknown and not included.", { count: total.waived_unknown })}`}</p>}
    {summary && <Table columns={[t(groupLabel), t("Calls"), t("Settled"), t("Released after failure"), t("Pending reconciliation"), t("Running"), t("Points consumed"), t("Cost (CNY)")]}>
      {summary.groups.map(group => <tr key={group.key}>
        <td className={`${cell} break-all`}>{group.label ?? group.key}</td>
        {[group.calls, group.settled, group.released, group.pending, group.running].map((value, index) => <td key={index} className={`${cell} tabular-nums`}>{value}</td>)}
        <td className={`${cell} tabular-nums`}>{formatPoints(group.consumed_units)}</td>
        <td className={`${cell} tabular-nums`}>{formatCny(group.cost_cny, unknown)}</td>
      </tr>)}
    </Table>}
    <div className="space-y-3">
      <h3 className="font-medium">{t("Call details")}</h3>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t("Student")}><select className={selectClass} value={filters.account_id} onChange={event => setFilter("account_id", event.target.value)}><option value="">{t("All")}</option>{options.accounts.map(item => <option key={item.key} value={item.key}>{item.label ?? item.key}</option>)}</select></Field>
        <Field label={t("Model")}><select className={selectClass} value={filters.model_id} onChange={event => setFilter("model_id", event.target.value)}><option value="">{t("All")}</option>{options.models.map(item => <option key={item.key} value={item.key}>{item.key}</option>)}</select></Field>
        <Field label={t("Status")}><select className={selectClass} value={filters.status} onChange={event => setFilter("status", event.target.value)}><option value="">{t("All")}</option>{(["settled", "released", "pending_reconciliation", "dispatching"] as const).map(value => <option key={value} value={value}>{t(statusLabel[value])}</option>)}</select></Field>
      </div>
      {detail && <Table columns={[t("Time"), t("Student"), t("Model"), t("Status"), t("Held points"), t("Points consumed"), t("Cost (CNY)")]}>
        {detail.items.map(item => <tr key={item.attempt_id}>
          <td className={cell}>{time(item.created_at)}</td>
          <td className={cell}>{item.username ?? item.account_id}</td>
          <td className={`${cell} break-all`}>{item.model_id}<div className="text-xs text-muted-foreground">{item.profile_id}</div></td>
          <td className={cell}><StatusChip tone={statusTone[item.status]}>{t(statusLabel[item.status])}</StatusChip>{item.manual_action && <div className="mt-1 text-xs text-muted-foreground">{t("Resolved manually")}</div>}{item.waived && <div className="mt-1 text-xs text-muted-foreground">{t("Switched to another relay; the student was not charged")}</div>}{item.pending_reason && <div className="mt-1 text-xs text-muted-foreground"><ReasonText code={item.pending_reason} /></div>}</td>
          <td className={`${cell} tabular-nums`}>{formatPoints(item.upper_bound_units)}</td>
          <td className={`${cell} tabular-nums`}>{formatPoints(item.consumed_units)}</td>
          <td className={`${cell} tabular-nums`}>{formatCny(item.cost_cny, unknown)}</td>
        </tr>)}
      </Table>}
      {detail && <div className="flex items-center gap-3 text-sm">
        <Button size="sm" variant="secondary" disabled={busy || offset === 0} onClick={() => setOffset(Math.max(offset - PAGE, 0))}>{t("Previous page")}</Button>
        <span className="tabular-nums">{detail.total ? `${offset + 1}–${Math.min(offset + PAGE, detail.total)} / ${detail.total}` : "0"}</span>
        <Button size="sm" variant="secondary" disabled={busy || offset + PAGE >= detail.total} onClick={() => setOffset(offset + PAGE)}>{t("Next page")}</Button>
      </div>}
    </div>
    <div className="space-y-3">
      <h3 className="font-medium">{t("Relay status")}</h3>
      <p className="text-xs text-muted-foreground">{t("Read from this backend process's memory: cleared on restart and accurate only with a single process.")}</p>
      {relays && !relays.length ? <EmptyState title={t("No relay calls since the last restart")} /> : relays && <Table columns={[t("Relay"), t("Model"), t("Balance"), t("Availability"), t("Average time"), t("Failures in a row")]}>
        {relays.map(row => <tr key={`${row.profile_id}:${row.model_id}`}>
          <td className={`${cell} break-all`}>{row.profile_id}</td>
          <td className={`${cell} break-all`}>{row.model_id}</td>
          <td className={`${cell} tabular-nums`}>{row.balance_ratio == null ? "—" : `${Math.round(row.balance_ratio * 100)}%`}</td>
          <td className={cell}>{row.unavailable_seconds > 0
            ? <StatusChip tone="warning">{t(`Relay paused: ${row.unavailable_reason ?? "unknown"}`)} · {Math.ceil(row.unavailable_seconds)}s</StatusChip>
            : <StatusChip tone="success">{t("Available")}</StatusChip>}</td>
          <td className={`${cell} tabular-nums`}>{row.average_seconds == null ? "—" : `${row.average_seconds.toFixed(1)}s (${row.samples})`}</td>
          <td className={`${cell} tabular-nums`}>{row.consecutive_failures}</td>
        </tr>)}
      </Table>}
    </div>
  </section>;
}
