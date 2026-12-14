"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { Button, Dialog, Field, InlineAlert } from "@/shared/ui";
import { inputClass, selectClass, SettingsPageHeader } from "@/components/settings/shared";
import { fetchAuthStatus } from "@/lib/auth";
import { browserStorage } from "@/shared/storage";
import { randomUuid } from "@/lib/random-uuid";
import { ApiError } from "@/shared/api/errors";
import { applyPlanAction, fetchAdminPlans, fetchPlanOperation, fetchPricing, formatPoints, operationIsUnknown, planErrorKey, previewErrorKey, previewModelRates, previewPlanAction, saveTemplate } from "./api";
import { PlanBalances } from "./MyPlanSection";
import PricingWorkspace from "./PricingWorkspace";
import { UnsellableModels } from "./UnsellableModels";
import type { ActionPreview, AdminPlans, ModelIdentity, PlanAction, PricingIndex, PricingReference, RatesPreview, TemplateVersion } from "./types";

type Draft = {
  kind: "plan" | "addon"; name: string; enabled: boolean; level: string;
  total_points: string; weekly_points: string; duration_days: string;
  grant_points: string; models: ModelIdentity[]; price: string; pricing_ref: PricingReference | null;
};
type Pending = { kind: "save" | PlanAction; body: Record<string, unknown> };
const fresh = (kind: Draft["kind"]): Draft => ({ kind, name: "", enabled: true, level: "", total_points: "", weekly_points: "", duration_days: "", grant_points: "", models: [], price: "", pricing_ref: null });
const points = (units: string | null) => units == null ? "" : formatPoints(units, "en-US").replaceAll(",", "");
const toDraft = (template: TemplateVersion): Draft => ({
  kind: template.kind, name: template.name, enabled: template.enabled,
  level: template.level?.toString() ?? "", duration_days: template.duration_days?.toString() ?? "",
  total_points: points(template.total_units), weekly_points: points(template.weekly_units), grant_points: points(template.grant_units),
  models: template.models.map(model => ({ profile_id: model.profile_id, model_id: model.model_id })),
  price: template.price ?? "", pricing_ref: template.pricing_ref ?? null,
});

export default function PlansWorkspace() {
  const { t } = useTranslation();
  const router = useRouter();
  const [data, setData] = useState<AdminPlans | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<TemplateVersion | null>(null);
  const [draft, setDraft] = useState<Draft>(() => fresh("plan"));
  const [savedDraft, setSavedDraft] = useState(() => JSON.stringify(fresh("plan")));
  const [pending, setPending] = useState<Pending | null>(null);
  const [canResend, setCanResend] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ActionPreview | null>(null);
  const [source, setSource] = useState("");
  const [accountId, setAccountId] = useState("");
  const [action, setAction] = useState<PlanAction>("activate");
  const [target, setTarget] = useState("");
  const [leave, setLeave] = useState<(() => void) | null>(null);
  const [pricing, setPricing] = useState<PricingIndex | null>(null);
  const [pricingOpen, setPricingOpen] = useState(false);
  const [pricingState, setPricingState] = useState({ dirty: false, pending: false });
  const [rates, setRates] = useState<RatesPreview | null>(null);
  const pricingStateChanged = useCallback((state: { dirty: boolean; pending: boolean }) => setPricingState(state), []);
  const storageKey = useRef("");
  const currentHref = useRef("");
  // 「开通套餐」从用户页带 ?account= 过来：选好学生后直接滚到「学生套餐操作」，不用在长长的模板表单里往下翻。
  const operationsRef = useRef<HTMLElement>(null);
  const deepLinkHandled = useRef(false);
  const scrollToOperations = useRef(false);
  // 报错、结果提示、「待确认」面板都在页面顶部，而管理员常常停在下面的「学生套餐操作」：
  // 它们一出现就滚到能看见的位置，不然点了按钮像什么都没发生。
  const messagesRef = useRef<HTMLDivElement>(null);
  const templateDirty = savedDraft !== JSON.stringify(draft);
  const dirty = templateDirty || !!source.trim() || pricingState.dirty || !!pending || restoreFailed;
  const disabled = loading || loadFailed || !data || busy || pending !== null || pricingState.pending || restoreFailed;
  const pricingRef = draft.pricing_ref;
  const ratesCurrent = !!pricingRef?.rate_preview_digest && pricingRef.price_version === pricing?.current_price_version && pricingRef.conversion_version === pricing?.current_conversion_version && pricingRef.expected_price_revision === pricing?.price_revision && pricingRef.expected_conversion_revision === pricing?.conversion_revision;
  const refreshPricing = useCallback(async () => { setPricing(await fetchPricing()); }, []);
  const latest = useMemo(() => {
    const map = new Map<string, TemplateVersion>();
    for (const template of data?.templates ?? []) {
      if (!map.has(template.template_id) || map.get(template.template_id)!.version < template.version) map.set(template.template_id, template);
    }
    return [...map.values()];
  }, [data]);
  const account = data?.accounts.find(item => item.account_id === accountId);
  const options = latest.filter(template => template.enabled && (action === "addon" ? template.kind === "addon" : template.kind === "plan" && (action !== "upgrade" || (template.level ?? 0) > (account?.snapshot.plan?.level ?? Infinity))));
  const targetTemplate = options.find(template => `${template.template_id}:${template.version}` === target);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [admin, prices] = await Promise.all([fetchAdminPlans(), fetchPricing()]);
      setData(admin); setPricing(prices); setLoadFailed(false);
      // "Set up a plan" on the users page links here with the student chosen.
      const wanted = new URLSearchParams(window.location.search).get("account");
      if (wanted && !deepLinkHandled.current && admin.accounts.some(item => item.account_id === wanted)) {
        deepLinkHandled.current = true;
        scrollToOperations.current = true;
        setAccountId(current => current || wanted);
      }
    } catch (cause) { setLoadFailed(true); setError(t(planErrorKey(cause, "Failed to load plans"))); } finally { setLoading(false); }
  }, [t]);
  useEffect(() => {
    if (error || notice || pending) messagesRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [error, notice, pending]);
  useEffect(() => {
    if (!data || !scrollToOperations.current) return;
    scrollToOperations.current = false;
    operationsRef.current?.scrollIntoView?.({ block: "start" });
  }, [data]);
  useEffect(() => {
    let live = true;
    void fetchAuthStatus().then(auth => {
      if (!live) return;
      if (!auth?.authenticated || (auth.enabled && !auth.is_admin && auth.role !== "admin")) { setLoading(false); setLoadFailed(true); setError(t("Unable to confirm account access.")); return; }
      storageKey.current = `dt:plans:pending:${auth.user_id ?? "local"}`;
      try {
        const saved = browserStorage.readRaw("session", storageKey.current);
        if (saved) {
          const restored = JSON.parse(saved) as { pending: Pending; draft: Draft };
          if (!restored?.pending || !["save", "activate", "upgrade", "addon"].includes(restored.pending.kind) || typeof restored.pending.body?.operation_id !== "string" || !restored.draft || !Array.isArray(restored.draft.models)) throw new Error("invalid pending snapshot");
          setPending(restored.pending); setDraft(restored.draft);
        }
      } catch { setRestoreFailed(true); }
      void load();
    });
    return () => { live = false; };
  }, [load, t]);
  const persistPending = (value: Pending | null) => {
    if (!storageKey.current) throw new ApiError({ code: "billing_identity_missing", message: "", scope: "settings", retryable: false });
    if (value) {
      const saved = browserStorage.writeRaw("session", storageKey.current, JSON.stringify({ pending: value, draft }));
      if (!saved) throw new ApiError({ code: "browser_storage_unavailable", message: "", scope: "settings", retryable: false });
    } else browserStorage.removeRaw("session", storageKey.current);
    setPending(value);
    setCanResend(false);
  };
  const finish = async (kind: Pending["kind"], result?: Record<string, unknown> | TemplateVersion | null) => {
    persistPending(null);
    setNotice(t(kind === "save" ? "Plan template saved" : kind === "upgrade" ? "Plan upgraded" : kind === "addon" ? "Add-on activated" : "Plan activated"));
    if (kind === "save" && result && "template_id" in result && "models" in result) {
      const saved = result as unknown as TemplateVersion;
      const next = toDraft(saved);
      setSelected(saved); setDraft(next); setSavedDraft(JSON.stringify(next));
    }
    setPreview(null); setSource("");
    await load();
  };
  const submitPending = async (value: Pending) => {
    if (restoreFailed) return;
    const recovering = pending !== null;
    if (recovering && (!canResend || pending.body.operation_id !== value.body.operation_id)) return;
    setCanResend(false);
    setBusy(true); setError(""); setNotice("");
    let sent = false;
    try {
      // An earlier send may already have committed; its durable snapshot stays unchanged.
      if (!recovering) persistPending(value);
      sent = true;
      const result = value.kind === "save" ? await saveTemplate(value.body) : await applyPlanAction(value.body);
      await finish(value.kind, result);
    } catch (cause) {
      if (!recovering && (!sent || !operationIsUnknown(cause))) {
        persistPending(null);
        setError(`${t("Changes did not take effect.")} ${t(planErrorKey(cause))}`);
      } else {
        if (recovering) setError(t(planErrorKey(cause, "Unable to confirm operation")));
        setNotice(t(value.kind === "save" ? "Confirming save result…" : value.kind === "upgrade" ? "Confirming upgrade result…" : value.kind === "addon" ? "Confirming add-on result…" : "Confirming activation result…"));
      }
    } finally { setBusy(false); }
  };
  const confirmPending = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const operation = await fetchPlanOperation(String(pending.body.operation_id));
      if (operation.operation_id === pending.body.operation_id && operation.status === "complete") await finish(pending.kind, operation.result);
      else {
        if (operation.operation_id === pending.body.operation_id && operation.status === "unknown") setCanResend(true);
        setNotice(t("The result is still being confirmed. Query the original operation."));
      }
    } catch (cause) { setError(t(planErrorKey(cause, "Unable to confirm operation"))); }
    finally { setBusy(false); }
  };
  const navigate = useCallback((next: () => void) => { if (dirty) setLeave(() => next); else next(); }, [dirty]);
  useEffect(() => {
    currentHref.current = window.location.href;
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const click = (event: MouseEvent) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, location.href);
      if (url.origin !== location.origin || url.href === location.href) return;
      event.preventDefault(); event.stopPropagation();
      setLeave(() => () => router.push(url.pathname + url.search + url.hash));
    };
    const pop = () => {
      const destination = window.location.href;
      window.history.pushState(window.history.state, "", currentHref.current);
      setLeave(() => () => router.push(destination));
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    window.addEventListener("popstate", pop);
    return () => { window.removeEventListener("beforeunload", unload); document.removeEventListener("click", click, true); window.removeEventListener("popstate", pop); };
  }, [dirty, router]);
  const choose = (template: TemplateVersion | null, kind: Draft["kind"] = "plan") => navigate(() => {
    if (pending) return;
    setSelected(template);
    const next = template ? toDraft(template) : fresh(kind);
    setDraft(next); setSavedDraft(JSON.stringify(next)); setRates(null); setNotice(""); setError("");
  });
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft(current => ({ ...current, [key]: value }));
  const save = () => {
    if (draft.price !== "" && !/^[0-9]+(\.[0-9]{1,2})?$/.test(draft.price)) {
      setError(t("Enter a non-negative CNY price with at most two decimal places."));
      return;
    }
    if (draft.kind === "plan" && (!ratesCurrent || !draft.models.length)) {
      setError(t("Select current saved price and conversion versions, then review server-generated rates."));
      return;
    }
    const content = {
      ...draft, name: draft.name.trim(), level: draft.kind === "plan" ? Number(draft.level) : null,
      duration_days: draft.kind === "plan" ? Number(draft.duration_days) : null,
      total_points: draft.kind === "plan" ? draft.total_points : null,
      weekly_points: draft.kind === "plan" ? draft.weekly_points : null,
      grant_points: draft.kind === "addon" ? draft.grant_points : null,
      models: draft.kind === "plan" ? draft.models.map(({ profile_id, model_id }) => ({ profile_id, model_id })) : [], price: draft.price || null, currency: "CNY",
      pricing_ref: draft.kind === "plan" ? draft.pricing_ref : null,
      operation_id: randomUuid(), template_id: selected?.template_id ?? null,
      expected_revision: selected?.revision ?? null,
    };
    void submitPending({ kind: "save", body: content });
  };
  const setPricingVersion = (kind: "price" | "conversion", version: string) => {
    if (!pricing) return;
    setRates(null);
    set("pricing_ref", {
      price_version: kind === "price" ? version : pricingRef?.price_version ?? "",
      conversion_version: kind === "conversion" ? version : pricingRef?.conversion_version ?? "",
      expected_price_revision: kind === "price" ? pricing.price_revision : pricingRef?.expected_price_revision ?? pricing.price_revision,
      expected_conversion_revision: kind === "conversion" ? pricing.conversion_revision : pricingRef?.expected_conversion_revision ?? pricing.conversion_revision,
      rate_preview_digest: "",
    });
  };
  const getRates = async () => {
    if (!pricingRef?.price_version || !pricingRef.conversion_version || !draft.models.length) return;
    setBusy(true); setError(""); setRates(null);
    try {
      const result = await previewModelRates({
        price_version: pricingRef.price_version, conversion_version: pricingRef.conversion_version,
        expected_price_revision: pricingRef.expected_price_revision, expected_conversion_revision: pricingRef.expected_conversion_revision,
        models: draft.models.map(({ profile_id, model_id }) => ({ profile_id, model_id })),
      });
      setRates(result);
      set("pricing_ref", { ...pricingRef, rate_preview_digest: result.blockers.length ? "" : result.rate_preview_digest });
    } catch (cause) { setError(t(planErrorKey(cause))); set("pricing_ref", { ...pricingRef, rate_preview_digest: "" }); }
    finally { setBusy(false); }
  };
  const getPreview = async () => {
    if (!targetTemplate) return;
    setBusy(true); setError("");
    try { setPreview(await previewPlanAction({ action, account_id: accountId, template_id: targetTemplate.template_id, version: targetTemplate.version })); }
    catch (cause) { setError(t(previewErrorKey(cause))); }
    finally { setBusy(false); }
  };
  const confirmAction = () => {
    if (!preview || !source.trim()) return;
    void submitPending({ kind: preview.action, body: {
      operation_id: randomUuid(), action: preview.action, account_id: preview.account_id,
      template_id: preview.template.template_id, version: preview.template.version,
      period_id: preview.period_id, expected_revision: preview.entitlement_revision, source_note: source.trim(),
    } });
  };
  const numberField = (key: "level" | "duration_days" | "total_points" | "weekly_points" | "grant_points", label: string) =>
    <Field label={t(label)}><input required inputMode={key === "level" || key === "duration_days" ? "numeric" : "decimal"} pattern={key === "level" || key === "duration_days" ? "[1-9][0-9]*" : "[0-9]+(\\.[0-9]{1,6})?"} className={inputClass} value={draft[key]} onChange={event => set(key, event.target.value)} /></Field>;
  return <div className="space-y-6">
    <SettingsPageHeader title={t("Plans and add-ons")} description={t("Manage saved templates and record approved offline activations.")} />
    <div ref={messagesRef} className="scroll-mt-4 space-y-6 empty:hidden">
      {restoreFailed && <InlineAlert tone="danger">{t("The pending operation could not be restored. Check the original operation before trying again.")}</InlineAlert>}
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {notice && <p role="status" aria-live="polite">{notice}</p>}
      {loading && <p role="status">{t("Loading plan information…")}</p>}
      {(!data || error) && <Button variant="secondary" disabled={busy || !!pending} onClick={() => navigate(() => void load())}>{t("Refresh")}</Button>}
      {pending && <div className="space-y-3 rounded-xl border border-border p-4"><p>{t("The result is still being confirmed. Query the original operation.")}</p><p className="break-all font-mono text-xs">{String(pending.body.operation_id)}</p><Button disabled={busy} onClick={() => void confirmPending()}>{t("Confirm original result")}</Button><Button variant="secondary" disabled={busy || !canResend} onClick={() => void submitPending(pending)}>{t("Resend the same operation")}</Button></div>}
    </div>
    <PricingWorkspace catalog={pricing} storageKey={storageKey.current} active={pricingOpen} blocked={!!pending || loading || loadFailed || restoreFailed} refreshCatalog={refreshPricing} onBack={() => navigate(() => setPricingOpen(false))} onStateChange={pricingStateChanged} />
    <div hidden={pricingOpen} className="space-y-6">
    <div className="grid min-w-0 gap-6 xl:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="space-y-2"><Button variant="secondary" disabled={disabled} onClick={() => choose(null, "plan")}>{t("New plan template")}</Button><Button variant="secondary" disabled={disabled} onClick={() => choose(null, "addon")}>{t("New add-on template")}</Button>{latest.map(template => <button key={template.template_id} type="button" disabled={disabled} className="block w-full rounded-lg border border-border p-3 text-left text-sm disabled:opacity-50" onClick={() => choose(template)}>{template.name}{" · v"}{template.version}<span className="mt-1 block text-xs text-muted-foreground">{t(template.kind === "plan" ? "Subscription plan" : "Add-on")} · {t(template.enabled ? "Enabled" : "Disabled")}</span></button>)}</aside>
      <form onSubmit={event => { event.preventDefault(); save(); }} className="space-y-4">
        <fieldset disabled={disabled} className="space-y-4">
          <h2 className="text-lg font-semibold">{t(draft.kind === "plan" ? "Plan template" : "Standard add-on template")} {selected && `· v${selected.version}`}</h2>
          <Field label={t("Name")}><input required className={inputClass} value={draft.name} onChange={event => set("name", event.target.value)} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.enabled} onChange={event => set("enabled", event.target.checked)} />{t("Enabled for new activations")}</label>
          <div className="grid gap-4 lg:grid-cols-2">{draft.kind === "plan" ? <>{numberField("level", "Plan level")}{numberField("duration_days", "Duration in days")}{numberField("total_points", "Total points")}{numberField("weekly_points", "Points per seven-day window")}</> : numberField("grant_points", "Fixed add-on points")}
            <Field label={t("Price (CNY yuan, optional)")} hint={!draft.price ? t("Offline price not set") : undefined}><input inputMode="decimal" pattern={"[0-9]+(\\.[0-9]{1,2})?"} className={inputClass} value={draft.price} onChange={event => set("price", event.target.value)} /></Field>
          </div>
          <p className="text-xs text-muted-foreground">{t("An unset price does not mean free or paid. No online payment is provided.")}</p>
        </fieldset>
          {draft.kind === "plan" && <div className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-medium">{t("Models and trusted meters")}</h3><Button variant="secondary" disabled={loading || loadFailed || busy || !!pending || restoreFailed} onClick={() => setPricingOpen(true)}>{t("Import CNY cost prices")}</Button></div><fieldset disabled={disabled} className="space-y-3">
            <div className="grid min-w-0 gap-4 lg:grid-cols-2"><Field label={t("Saved price version")}><select className={selectClass} value={pricingRef?.price_version ?? ""} onChange={event => setPricingVersion("price", event.target.value)}><option value="">{t("Select current ready price version")}</option>{pricing?.price_versions.filter(version => version.status === "ready").map(version => <option key={version.version} value={version.version}>{version.version}{version.version !== pricing.current_price_version ? ` · ${t("Historical version")}` : ""}</option>)}</select></Field><Field label={t("Saved conversion version")}><select className={selectClass} value={pricingRef?.conversion_version ?? ""} onChange={event => setPricingVersion("conversion", event.target.value)}><option value="">{t("Select current conversion version")}</option>{pricing?.conversion_versions.map(version => <option key={version.version} value={version.version}>{version.version} · {t("Points per CNY yuan (N)")}: {version.points_per_cny}{version.version !== pricing.current_conversion_version ? ` · ${t("Historical version")}` : ""}</option>)}</select></Field></div>
            {!pricing?.current_conversion_version && <p className="text-sm">{t("No conversion rule is set. Prices can be saved; plan rates cannot be generated.")}</p>}
            {!ratesCurrent && <p className="text-sm text-muted-foreground">{t("Select current saved price and conversion versions, then review server-generated rates.")}</p>}
            <UnsellableModels models={data?.unavailable_models ?? []} anySellable={!!data?.models.length} />
            {data?.models.map(option => {
            const selectedModel = draft.models.find(model => model.profile_id === option.profile_id && model.model_id === option.model_id);
            return <div key={`${option.profile_id}:${option.model_id}`} className="space-y-3 rounded-lg border border-border p-3">
              <label className="flex min-w-0 items-start gap-2 text-sm [overflow-wrap:anywhere]"><input type="checkbox" disabled={!option.available_meter_ids.length} checked={!!selectedModel} onChange={event => { set("models", event.target.checked ? [...draft.models, { profile_id: option.profile_id, model_id: option.model_id }] : draft.models.filter(model => model !== selectedModel)); if (pricingRef) set("pricing_ref", { ...pricingRef, rate_preview_digest: "" }); setRates(null); }} />{option.model_name || option.model || option.model_id}</label>
              {selectedModel && <div className="space-y-1 text-sm [overflow-wrap:anywhere]" aria-label={t("Read-only model rates")}>{(rates?.models ?? (pricingRef?.rate_preview_digest ? selected?.models : []) ?? []).filter(model => model.profile_id === option.profile_id && model.model_id === option.model_id).map(model => <p key={model.model_id}>{Object.entries(model.rates_units).map(([category, value]) => `${t(`Rate: ${category}`)}: ${formatPoints(value)}`).join(" / ")} {t("points per million tokens")}</p>)}</div>}
            </div>;
          })}<Button variant="secondary" disabled={!pricingRef?.price_version || !pricingRef.conversion_version || !draft.models.length} onClick={() => void getRates()}>{t("Review server-generated rates")}</Button>{rates?.blockers.length ? <ul className="space-y-1 text-sm">{rates.blockers.map((blocker, index) => <li className="[overflow-wrap:anywhere]" key={index}>{blocker.path}: {blocker.reason}</li>)}</ul> : null}<p className="text-xs text-muted-foreground">{t("Rates are derived by the server. Saving prices or N does not save or activate this plan.")}</p></fieldset></div>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"><p className="text-xs" role="status">{templateDirty ? t("Unsaved changes") : t("No unsaved changes")}</p><Button type="submit" disabled={disabled || !templateDirty} loading={busy}>{t("Save template")}</Button></div>
      </form>
    </div>
    <section ref={operationsRef} className="scroll-mt-4 space-y-4 border-t border-border pt-6"><h2 className="text-lg font-semibold">{t("Student plan operations")}</h2><fieldset disabled={disabled} className="grid gap-4 lg:grid-cols-2">
      <Field label={t("Student")}><select className={selectClass} value={accountId} onChange={event => { setAccountId(event.target.value); setTarget(""); setPreview(null); }}><option value="">{t("Select student")}</option>{data?.accounts.map(student => <option key={student.account_id} value={student.account_id}>{student.username}</option>)}</select></Field>
      <Field label={t("Operation")}><select className={selectClass} value={action} onChange={event => { setAction(event.target.value as PlanAction); setTarget(""); setPreview(null); }}><option value="activate">{t("Activate plan")}</option><option value="upgrade">{t("Upgrade plan")}</option><option value="addon">{t("Activate standard add-on")}</option></select></Field>
      <Field label={t("Saved enabled version")}><select className={selectClass} value={target} onChange={event => { setTarget(event.target.value); setPreview(null); }}><option value="">{t("Select template version")}</option>{options.map(template => <option key={template.template_id} value={`${template.template_id}:${template.version}`}>{template.name}{" · v"}{template.version}</option>)}</select></Field>
      <Field label={t("Actual purchase or approval source")}><textarea required className={inputClass} value={source} onChange={event => setSource(event.target.value)} /></Field>
    </fieldset>{account && <PlanBalances snapshot={account.snapshot} />}<Button disabled={disabled || !accountId || !targetTemplate || !source.trim()} onClick={() => void getPreview()}>{t("Review server preview")}</Button></section>
    </div>
    <Dialog open={!!preview} title={t(action === "upgrade" ? "Confirm plan upgrade" : action === "addon" ? "Confirm add-on activation" : "Confirm plan activation")} onClose={() => setPreview(null)} busy={busy} closeLabel={t("Close")} size="lg" footer={<><Button data-autofocus variant="secondary" disabled={busy} onClick={() => setPreview(null)}>{t("Return to review")}</Button><Button disabled={busy || !!pending || !source.trim()} loading={busy} onClick={confirmAction}>{t("Confirm")}</Button></>}>
      {preview && <div className="space-y-4 text-sm"><p>{account?.username} · {preview.template.name} · {t("Plan level")} {preview.template.level ?? "—"}{" · v"}{preview.template.version}</p><p className="tabular-nums">{t("Points issued by this operation")}: {formatPoints(preview.delta_units ?? preview.template.grant_units ?? preview.template.total_units)}</p><PlanBalances snapshot={preview.snapshot} />{preview.action === "upgrade" && <p>{t("Plan total")}: {formatPoints(preview.snapshot.plan?.total_units)}</p>}{preview.action !== "addon" && <p>{t("New total points")}: {formatPoints(preview.template.total_units)} · {t("New weekly limit")}: {formatPoints(preview.template.weekly_units)} · {t("New weekly remaining")}: {formatPoints(preview.new_week_remaining_units)}</p>}<p className="break-all">{t("Period")}: {preview.period_id ?? t("New period")} · {t("Starts")}: {new Date(preview.started_at).toLocaleString()}{" (UTC "}{preview.started_at}) · {t("Expires")}: {new Date(preview.expires_at).toLocaleString()}{" (UTC "}{preview.expires_at})</p><p>{t(preview.action === "upgrade" ? "Only the difference from the current frozen total is issued. The original start, expiry, week anchor, consumption, reservations and add-ons are retained. New attempts use the new models and rates; existing attempts retain their snapshot." : preview.action === "addon" ? "This fixed add-on expires with the original period. It does not change model access, the weekly limit or expiry." : "This starts one new period from the server confirmation time.")}</p>{preview.action !== "addon" && <div><p>{t("Plan models and rates")}</p>{preview.template.models.map(model => <p key={`${model.profile_id}:${model.model_id}`} className="break-all">{model.model_id} · {model.meter_id} · {Object.entries(model.rates_units).map(([key, value]) => `${t(`Rate: ${key}`)} ${formatPoints(value)}`).join(" / ")} {t("points per million tokens")}</p>)}</div>}<p>{t("Actual purchase or approval source")}: {source}</p></div>}
    </Dialog>
    <Dialog open={!!leave} title={t("Unsaved changes")} onClose={() => setLeave(null)} closeLabel={t("Close")} size="sm" footer={<><Button data-autofocus variant="secondary" onClick={() => setLeave(null)}>{t("Keep editing")}</Button><Button variant="danger" onClick={() => { const next = leave; setLeave(null); next?.(); }}>{t("Discard")}</Button></>}><p>{t("Leave without saving these changes? Pending operation IDs are retained.")}</p></Dialog>
  </div>;
}
