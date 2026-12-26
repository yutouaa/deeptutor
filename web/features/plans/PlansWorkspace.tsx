"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ActionButton, CHECK_CLASS, inputClass, META_TEXT, ROW_TEXT, SECTION_BODY, selectClass, SettingSection, subPanelClass } from "@/components/ui/page-kit";
import { Button, cn, Dialog, Field, InlineAlert, Skeleton } from "@/shared/ui";
import { fetchAuthStatus } from "@/lib/auth";
import { browserStorage } from "@/shared/storage";
import { randomUuid } from "@/lib/random-uuid";
import { ApiError } from "@/shared/api/errors";
import { applyPlanAction, fetchAdminPlans, fetchPlanOperation, fetchPricing, formatPoints, operationIsUnknown, planErrorKey, previewErrorKey, previewModelRates, previewPlanAction, saveTemplate } from "./api";
import { latestTemplates } from "./latest-templates";
import { draftFromTemplate, freshDraft, isValidPrice, operationTemplates, templateSaveBody, type Draft } from "./plan-draft";
import { PlanBalances } from "./MyPlanPanel";
import PricingWorkspace from "./PricingWorkspace";
import { UnsellableModels } from "./UnsellableModels";
import type { ActionPreview, AdminPlans, PlanAction, PricingIndex, RatesPreview, TemplateVersion } from "./types";

type Pending = { kind: "save" | PlanAction; body: Record<string, unknown> };
/** 正在跑的是哪一件事：全页的按钮都停用，转圈只出现在按下去的那个上。 */
type Step = "save" | "confirm" | "resend" | "query" | "rates" | "preview";

export default function PlansWorkspace() {
  const { t } = useTranslation();
  const router = useRouter();
  const [data, setData] = useState<AdminPlans | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<TemplateVersion | null>(null);
  const [draft, setDraft] = useState<Draft>(() => freshDraft("plan"));
  const [savedDraft, setSavedDraft] = useState(() => JSON.stringify(freshDraft("plan")));
  const [pending, setPending] = useState<Pending | null>(null);
  const [canResend, setCanResend] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [busy, setBusy] = useState<Step | null>(null);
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
  const pricingButtonRef = useRef<HTMLButtonElement>(null);
  const pricingWasOpen = useRef(false);
  const templateDirty = savedDraft !== JSON.stringify(draft);
  const dirty = templateDirty || !!source.trim() || pricingState.dirty || !!pending || restoreFailed;
  const disabled = loading || loadFailed || !data || busy !== null || pending !== null || pricingState.pending || restoreFailed;
  // 头一次发送还在路上时，挂起快照已经存好、按钮都停用，但「待确认」面板先不出：
  // 正常几百毫秒就有结果，闪一下只会吓人。结果不明（或本来就是恢复出来的）才显示。
  const unconfirmed = pending !== null && busy !== "save" && busy !== "confirm";
  const pricingRef = draft.pricing_ref;
  // 价格只认「当前就绪版本」：之后存的草稿不改任何费率，不会让已审过的费率过期。
  const ratesCurrent = !!pricingRef?.rate_preview_digest && pricingRef.price_version === pricing?.current_price_version && pricingRef.conversion_version === pricing?.current_conversion_version && pricingRef.expected_conversion_revision === pricing?.conversion_revision;
  const refreshPricing = useCallback(async () => { setPricing(await fetchPricing()); }, []);
  const latest = useMemo(() => latestTemplates(data?.templates ?? []), [data]);
  const account = data?.accounts.find(item => item.account_id === accountId);
  const options = operationTemplates(latest, action, account?.snapshot.plan?.level);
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
    if (error || notice || unconfirmed) messagesRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [error, notice, unconfirmed]);
  // 从价格页回来，回到刚才离开的那个按钮（打开时由价格页自己滚到开头）。
  useLayoutEffect(() => {
    if (pricingWasOpen.current && !pricingOpen) pricingButtonRef.current?.scrollIntoView?.({ block: "center" });
    pricingWasOpen.current = pricingOpen;
  }, [pricingOpen]);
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
      const next = draftFromTemplate(saved);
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
    setBusy(recovering ? "resend" : value.kind === "save" ? "save" : "confirm"); setError(""); setNotice("");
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
    } finally { setBusy(null); }
  };
  const confirmPending = async () => {
    if (!pending) return;
    setBusy("query");
    try {
      const operation = await fetchPlanOperation(String(pending.body.operation_id));
      if (operation.operation_id === pending.body.operation_id && operation.status === "complete") await finish(pending.kind, operation.result);
      else {
        if (operation.operation_id === pending.body.operation_id && operation.status === "unknown") setCanResend(true);
        setNotice(t("The result is still being confirmed. Query the original operation."));
      }
    } catch (cause) { setError(t(planErrorKey(cause, "Unable to confirm operation"))); }
    finally { setBusy(null); }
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
    const next = template ? draftFromTemplate(template) : freshDraft(kind);
    setDraft(next); setSavedDraft(JSON.stringify(next)); setRates(null); setNotice(""); setError("");
  });
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft(current => ({ ...current, [key]: value }));
  const save = () => {
    if (!isValidPrice(draft.price)) {
      setError(t("Enter a non-negative CNY price with at most two decimal places."));
      return;
    }
    if (draft.kind === "plan" && (!ratesCurrent || !draft.models.length)) {
      setError(t("Select current saved price and conversion versions, then review server-generated rates."));
      return;
    }
    const content = { ...templateSaveBody(draft, selected), operation_id: randomUuid() };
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
    setBusy("rates"); setError("");
    try {
      const result = await previewModelRates({
        price_version: pricingRef.price_version, conversion_version: pricingRef.conversion_version,
        expected_price_revision: pricingRef.expected_price_revision, expected_conversion_revision: pricingRef.expected_conversion_revision,
        models: draft.models.map(({ profile_id, model_id }) => ({ profile_id, model_id })),
      });
      setRates(result);
      set("pricing_ref", { ...pricingRef, rate_preview_digest: result.blockers.length ? "" : result.rate_preview_digest });
    } catch (cause) { setError(t(planErrorKey(cause))); setRates(null); set("pricing_ref", { ...pricingRef, rate_preview_digest: "" }); }
    finally { setBusy(null); }
  };
  const getPreview = async () => {
    if (!targetTemplate) return;
    setBusy("preview"); setError("");
    try { setPreview(await previewPlanAction({ action, account_id: accountId, template_id: targetTemplate.template_id, version: targetTemplate.version })); }
    catch (cause) { setError(t(previewErrorKey(cause))); }
    finally { setBusy(null); }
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
  return <div>
    <div ref={messagesRef} className="mb-4 scroll-mt-4 space-y-3 empty:hidden">
      {restoreFailed && <InlineAlert tone="danger">{t("The pending operation could not be restored. Check the original operation before trying again.")}</InlineAlert>}
      {error && <InlineAlert tone="danger" className="dt-detail-in">{error}</InlineAlert>}
      {notice && <InlineAlert tone={busy || pending ? "info" : "success"} aria-live="polite" className="dt-detail-in">{notice}</InlineAlert>}
      {(loadFailed || error) && <ActionButton variant="secondary" disabled={busy !== null || !!pending} loading={loading} onClick={() => navigate(() => void load())}>{t("Refresh")}</ActionButton>}
      {pending && unconfirmed && <InlineAlert tone="warning" className="dt-detail-in"><p>{t("The result is still being confirmed. Query the original operation.")}</p><p className="mt-1 break-all text-xs">{String(pending.body.operation_id)}</p><div className="mt-3 flex flex-wrap gap-2"><ActionButton disabled={busy !== null} loading={busy === "query"} onClick={() => void confirmPending()}>{t("Confirm original result")}</ActionButton><ActionButton variant="secondary" disabled={busy !== null || !canResend} loading={busy === "resend"} onClick={() => void submitPending(pending)}>{t("Resend the same operation")}</ActionButton></div></InlineAlert>}
    </div>
    {loading && !data && <p role="status" className="sr-only">{t("Loading plan information…")}</p>}
    <PricingWorkspace catalog={pricing} storageKey={storageKey.current} active={pricingOpen} blocked={!!pending || loading || loadFailed || restoreFailed} refreshCatalog={refreshPricing} onBack={() => navigate(() => setPricingOpen(false))} onStateChange={pricingStateChanged} />
    <div hidden={pricingOpen}>
    <div className="grid min-w-0 gap-x-5 xl:grid-cols-[212px_minmax(0,1fr)]">
      <aside className="mb-4 grid content-start gap-1">
        <div className="mb-1 flex flex-wrap gap-2 xl:grid"><ActionButton variant="secondary" disabled={disabled} onClick={() => choose(null, "plan")}>{t("New plan template")}</ActionButton><ActionButton variant="secondary" disabled={disabled} onClick={() => choose(null, "addon")}>{t("New add-on template")}</ActionButton></div>
        <div className="grid content-start gap-0.5 sm:max-xl:grid-cols-2">
          {loading && !data && [0, 1, 2].map(index => <Skeleton key={index} className="h-[54px]" />)}
          {latest.map(template => { const current = selected?.template_id === template.template_id; return <button key={template.template_id} type="button" disabled={disabled} aria-pressed={current} className={cn("block w-full rounded-lg px-2.5 py-2 text-left text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:opacity-50", current ? "bg-accent font-medium" : "hover:bg-accent/60")} onClick={() => choose(template)}>{template.name}{" · v"}{template.version}<span className="mt-0.5 block text-xs font-normal text-muted-foreground">{t(template.kind === "plan" ? "Subscription plan" : "Add-on")} · {t(template.enabled ? "Enabled" : "Disabled")}</span></button>; })}
        </div>
      </aside>
      <form onSubmit={event => { event.preventDefault(); save(); }} className="min-w-0">
        <SettingSection title={`${t(draft.kind === "plan" ? "Plan template" : "Standard add-on template")}${selected ? ` · v${selected.version}` : ""}`}>
        <fieldset disabled={disabled} className={cn(SECTION_BODY, "space-y-4")}>
          <Field label={t("Name")}><input required className={inputClass} value={draft.name} onChange={event => set("name", event.target.value)} /></Field>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" className={CHECK_CLASS} checked={draft.enabled} onChange={event => set("enabled", event.target.checked)} />{t("Enabled for new activations")}</label>
          <div className="grid gap-4 md:grid-cols-2">{draft.kind === "plan" ? <>{numberField("level", "Plan level")}{numberField("duration_days", "Duration in days")}{numberField("total_points", "Total points")}{numberField("weekly_points", "Points per seven-day window")}</> : numberField("grant_points", "Fixed add-on points")}
            <Field label={t("Price (CNY yuan, optional)")} hint={!draft.price ? t("Offline price not set") : undefined}><input inputMode="decimal" pattern={"[0-9]+(\\.[0-9]{1,2})?"} className={inputClass} value={draft.price} onChange={event => set("price", event.target.value)} /></Field>
          </div>
          <p className={META_TEXT}>{t("An unset price does not mean free or paid. No online payment is provided.")}</p>
        </fieldset>
        </SettingSection>
          {draft.kind === "plan" && <SettingSection title={t("Models and trusted meters")}><fieldset disabled={disabled} className={cn(SECTION_BODY, "space-y-3")}>
            <div className="grid min-w-0 gap-4 md:grid-cols-2"><Field label={t("Saved price version")}><select className={selectClass} value={pricingRef?.price_version ?? ""} onChange={event => setPricingVersion("price", event.target.value)}><option value="">{t("Select current ready price version")}</option>{pricing?.price_versions.filter(version => version.status === "ready").map(version => <option key={version.version} value={version.version}>{version.version}{version.version !== pricing.current_price_version ? ` · ${t("Historical version")}` : ""}</option>)}</select></Field><Field label={t("Saved conversion version")}><select className={selectClass} value={pricingRef?.conversion_version ?? ""} onChange={event => setPricingVersion("conversion", event.target.value)}><option value="">{t("Select current conversion version")}</option>{pricing?.conversion_versions.map(version => <option key={version.version} value={version.version}>{version.version} · {t("Points per CNY yuan (N)")}: {version.points_per_cny}{version.version !== pricing.current_conversion_version ? ` · ${t("Historical version")}` : ""}</option>)}</select></Field></div>
            {pricing && !pricing.current_conversion_version && <p className={ROW_TEXT}>{t("No conversion rule is set. Prices can be saved; plan rates cannot be generated.")}</p>}
            {!ratesCurrent && <p className={ROW_TEXT}>{t("Select current saved price and conversion versions, then review server-generated rates.")}</p>}
            <UnsellableModels models={data?.unavailable_models ?? []} anySellable={!!data?.models.length} />
            {loading && !data && [0, 1].map(index => <Skeleton key={index} className="h-[46px]" />)}
            {data?.models.map(option => {
            const selectedModel = draft.models.find(model => model.profile_id === option.profile_id && model.model_id === option.model_id);
            return <div key={`${option.profile_id}:${option.model_id}`} className={cn(subPanelClass, "space-y-2 px-3.5 py-3")}>
              <label className="flex min-w-0 items-center gap-2 text-[13px] [overflow-wrap:anywhere]"><input type="checkbox" className={CHECK_CLASS} disabled={!option.available_meter_ids.length} checked={!!selectedModel} onChange={event => { set("models", event.target.checked ? [...draft.models, { profile_id: option.profile_id, model_id: option.model_id }] : draft.models.filter(model => model !== selectedModel)); if (pricingRef) set("pricing_ref", { ...pricingRef, rate_preview_digest: "" }); setRates(null); }} />{option.model_name || option.model || option.model_id}</label>
              {selectedModel && <div className={cn(META_TEXT, "space-y-1 [overflow-wrap:anywhere]")} aria-label={t("Read-only model rates")}>{(rates?.models ?? (pricingRef?.rate_preview_digest ? selected?.models : []) ?? []).filter(model => model.profile_id === option.profile_id && model.model_id === option.model_id).map(model => <p key={model.model_id}>{Object.entries(model.rates_units).map(([category, value]) => `${t(`Rate: ${category}`)}: ${formatPoints(value)}`).join(" / ")} {t("points per million tokens")}</p>)}</div>}
            </div>;
          })}
          {rates?.blockers.length ? <ul className={cn(ROW_TEXT, "space-y-1")}>{rates.blockers.map((blocker, index) => <li className="[overflow-wrap:anywhere]" key={index}>{blocker.path}: {blocker.reason}</li>)}</ul> : null}
          <p className={META_TEXT}>{t("Rates are derived by the server. Saving prices or N does not save or activate this plan.")}</p>
          </fieldset>
          <div className="flex flex-wrap gap-2 pb-4">
            <ActionButton variant="secondary" disabled={disabled || !pricingRef?.price_version || !pricingRef.conversion_version || !draft.models.length} loading={busy === "rates"} onClick={() => void getRates()}>{t("Review server-generated rates")}</ActionButton>
            <ActionButton ref={pricingButtonRef} variant="secondary" disabled={loading || loadFailed || busy !== null || !!pending || restoreFailed} onClick={() => setPricingOpen(true)}>{t("Set CNY cost prices")}</ActionButton>
          </div>
          </SettingSection>}
        <div className="mb-6 flex flex-wrap items-center justify-end gap-3"><p className={META_TEXT} role="status">{templateDirty ? t("Unsaved changes") : t("No unsaved changes")}</p><ActionButton type="submit" disabled={disabled || !templateDirty} loading={busy === "save"}>{t("Save template")}</ActionButton></div>
      </form>
    </div>
    <section ref={operationsRef} className="scroll-mt-4"><SettingSection title={t("Student plan operations")}><div className={cn(SECTION_BODY, "space-y-4")}><fieldset disabled={disabled} className="grid items-start gap-4 md:grid-cols-2">
      <Field label={t("Student")}><select className={selectClass} value={accountId} onChange={event => { setAccountId(event.target.value); setTarget(""); setPreview(null); }}><option value="">{t("Select student")}</option>{data?.accounts.map(student => <option key={student.account_id} value={student.account_id}>{student.username}</option>)}</select></Field>
      <Field label={t("Operation")}><select className={selectClass} value={action} onChange={event => { setAction(event.target.value as PlanAction); setTarget(""); setPreview(null); }}><option value="activate">{t("Activate plan")}</option><option value="upgrade">{t("Upgrade plan")}</option><option value="addon">{t("Activate standard add-on")}</option></select></Field>
      <Field label={t("Saved enabled version")}><select className={selectClass} value={target} onChange={event => { setTarget(event.target.value); setPreview(null); }}><option value="">{t("Select template version")}</option>{options.map(template => <option key={template.template_id} value={`${template.template_id}:${template.version}`}>{template.name}{" · v"}{template.version}</option>)}</select></Field>
      <Field label={t("Actual purchase or approval source")}><textarea required className={inputClass} value={source} onChange={event => setSource(event.target.value)} /></Field>
    </fieldset>{account && <PlanBalances snapshot={account.snapshot} />}<ActionButton disabled={disabled || !accountId || !targetTemplate || !source.trim()} loading={busy === "preview"} onClick={() => void getPreview()}>{t("Review server preview")}</ActionButton></div></SettingSection></section>
    </div>
    <Dialog open={!!preview} title={t(action === "upgrade" ? "Confirm plan upgrade" : action === "addon" ? "Confirm add-on activation" : "Confirm plan activation")} onClose={() => setPreview(null)} busy={busy !== null} closeLabel={t("Close")} size="lg" footer={<><Button data-autofocus variant="ghost" disabled={busy !== null} onClick={() => setPreview(null)}>{t("Return to review")}</Button><Button disabled={busy !== null || !!pending || !source.trim()} loading={busy === "confirm"} onClick={confirmAction}>{t("Confirm")}</Button></>}>
      {/* 弹窗挡着页面，没做成或结果不明也得在弹窗里说一声；「待确认」面板在「返回核对」后面。 */}
      {(error || unconfirmed) && <InlineAlert tone={unconfirmed ? "warning" : "danger"} className="dt-detail-in mb-4">{unconfirmed ? t("The result is still being confirmed. Query the original operation.") : error}</InlineAlert>}
      {preview && <div className="space-y-4 text-sm"><p>{account?.username} · {preview.template.name} · {t("Plan level")} {preview.template.level ?? "—"}{" · v"}{preview.template.version}</p><p className="tabular-nums">{t("Points issued by this operation")}: {formatPoints(preview.delta_units ?? preview.template.grant_units ?? preview.template.total_units)}</p><PlanBalances snapshot={preview.snapshot} />{preview.action === "upgrade" && <p>{t("Plan total")}: {formatPoints(preview.snapshot.plan?.total_units)}</p>}{preview.action !== "addon" && <p>{t("New total points")}: {formatPoints(preview.template.total_units)} · {t("New weekly limit")}: {formatPoints(preview.template.weekly_units)} · {t("New weekly remaining")}: {formatPoints(preview.new_week_remaining_units)}</p>}<p className="break-all">{t("Period")}: {preview.period_id ?? t("New period")} · {t("Starts")}: {new Date(preview.started_at).toLocaleString()}{" (UTC "}{preview.started_at}) · {t("Expires")}: {new Date(preview.expires_at).toLocaleString()}{" (UTC "}{preview.expires_at})</p><p>{t(preview.action === "upgrade" ? "Only the difference from the current frozen total is issued. The original start, expiry, week anchor, consumption, reservations and add-ons are retained. New attempts use the new models and rates; existing attempts retain their snapshot." : preview.action === "addon" ? "This fixed add-on expires with the original period. It does not change model access, the weekly limit or expiry." : "This starts one new period from the server confirmation time.")}</p>{preview.action !== "addon" && <div><p>{t("Plan models and rates")}</p>{preview.template.models.map(model => <p key={`${model.profile_id}:${model.model_id}`} className="break-all">{model.model_id} · {model.meter_id} · {Object.entries(model.rates_units).map(([key, value]) => `${t(`Rate: ${key}`)} ${formatPoints(value)}`).join(" / ")} {t("points per million tokens")}</p>)}</div>}<p>{t("Actual purchase or approval source")}: {source}</p></div>}
    </Dialog>
    <ConfirmDialog open={!!leave} title={t("Unsaved changes")} tone="danger" confirmLabel={t("Discard")} cancelLabel={t("Keep editing")} onCancel={() => setLeave(null)} onConfirm={() => { const next = leave; setLeave(null); next?.(); }}>{t("Leave without saving these changes? Pending operation IDs are retained.")}</ConfirmDialog>
  </div>;
}
