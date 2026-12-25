"use client";

/* Hallmark · component: 套餐页价格核对工作区 · 复用原主题、字体及交互组件。 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton, HAIRLINE, HEADER_BUTTON, inputClass, META_TEXT, ROW_TEXT, ROW_TITLE, SECTION_BODY, SegmentedButtons, SettingSection, subPanelClass } from "@/components/ui/page-kit";
import { randomUuid } from "@/lib/random-uuid";
import { ApiError } from "@/shared/api/errors";
import { browserStorage } from "@/shared/storage";
import { Button, cn, Dialog, Field, InlineAlert, Skeleton } from "@/shared/ui";
import { fetchPlanOperation, fetchPricingModels, operationIsUnknown, planErrorKey, previewPricing, saveConversionVersion, savePriceVersion } from "./api";
import PriceForm from "./PriceForm";
import { buildDocument, hasIssues, pickFields, rowsFor, sameFields, type PriceRow, type RowFields } from "./price-form";
import { entrySummary, findEntry, type JsonRecord } from "./pricing-summary";
import type { ConversionSaveRequest, ConversionVersion, PricePreview, PricePreviewRequest, PriceSaveRequest, PriceVersion, PricingIndex, PricingModelOption } from "./types";

/** 折起来的一块（历史版本、整理后的文档）。 */
const FOLD = cn(subPanelClass, "px-3.5 py-3");
const FOLD_TITLE = "cursor-pointer text-[13px] font-medium";
/** 选文件：把浏览器自带的灰按钮换成和别的按钮一样的底色和圆角。 */
const FILE_CLASS = `${inputClass} cursor-pointer py-2 file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-2.5 file:py-0.5 file:text-[12.5px] file:font-medium file:text-foreground`;

type Kind = "price" | "conversion";
/** 这一栏正在跑的是哪一件事：按钮照旧都停用，转圈只出现在按下去的那个上。 */
type Step = "review" | "save" | "resend" | "query";
/** 价格文本能读成对象就返回对象，读不了（空、坏 JSON、数组）返回 null。 */
function parseObject(text: string | undefined): JsonRecord | null {
  if (!text?.trim()) return null;
  try { const value: unknown = JSON.parse(text); return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : null; } catch { return null; }
}
type Pending = { kind: "price"; body: PriceSaveRequest; text: string } | { kind: "conversion"; body: ConversionSaveRequest; text: string };
type Props = {
  catalog: PricingIndex | null; storageKey: string; active: boolean; blocked: boolean;
  refreshCatalog: () => Promise<void>; onBack: () => void;
  onStateChange: (state: { dirty: boolean; pending: boolean }) => void;
};

export default function PricingWorkspace({ catalog, storageKey, active, blocked, refreshCatalog, onBack, onStateChange }: Props) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [savedText, setSavedText] = useState("");
  const [points, setPoints] = useState("");
  const [savedPoints, setSavedPoints] = useState("");
  const [review, setReview] = useState<{ request: PricePreviewRequest; preview: PricePreview } | null>(null);
  const [pending, setPending] = useState<Partial<Record<Kind, Pending>>>({});
  const [busy, setBusy] = useState<Partial<Record<Kind, Step | null>>>({});
  const [canResend, setCanResend] = useState<Partial<Record<Kind, boolean>>>({});
  const [notice, setNotice] = useState<Partial<Record<Kind, string>>>({});
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<"ready" | "draft" | "conversion" | null>(null);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [conversionReview, setConversionReview] = useState<Omit<ConversionSaveRequest, "operation_id"> | null>(null);
  // 价格有两种填法：表单（默认）和直接改 JSON。表单是 JSON 的一个视图：点「校对」时才生成文档，
  // 之后的预览、保存、挂起快照都和手写 JSON 走同一条路，服务端照旧是唯一的裁判。
  const [mode, setMode] = useState<"form" | "json">("form");
  const [models, setModels] = useState<PricingModelOption[] | null>(null);
  const [modelsFailed, setModelsFailed] = useState(false);
  const [form, setForm] = useState<{ seed: JsonRecord | null; edits: Record<string, RowFields> }>({ seed: null, edits: {} });
  const [showIssues, setShowIssues] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  // 打开时整页换成价格页：滚到它的开头，不然停在原来的滚动位置，一眼看到的是表单中间。
  useLayoutEffect(() => { if (active) sectionRef.current?.scrollIntoView?.({ block: "start" }); }, [active]);
  // 保存按钮在长页面下面，报错写在顶上：一出现就滚到能看见，不然像是存好了。
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView?.({ block: "nearest" }); }, [error]);
  const loadModels = useCallback(() => fetchPricingModels().then(result => { setModels(result.models); setModelsFailed(false); }, () => setModelsFailed(true)), []);
  useEffect(() => { if (active) void loadModels(); }, [active, loadModels]);
  const showForm = mode === "form" && !!models;
  const showJson = mode === "json" || (modelsFailed && !models);
  const savedDocument = useMemo(() => catalog?.price_versions.find(version => version.version === catalog.latest_price_version)?.document ?? null, [catalog]);
  const defaultEvidence = t("As stated on the supplier's price page");
  const pendingSeed = useMemo(() => parseObject(pending.price?.text), [pending.price?.text]);
  const seed = pending.price ? pendingSeed : form.seed;
  const baseRows = useMemo(() => models ? rowsFor(models, savedDocument, seed, defaultEvidence) : [], [models, savedDocument, seed, defaultEvidence]);
  const savedRows = useMemo(() => models && seed ? rowsFor(models, savedDocument, null, defaultEvidence) : baseRows, [models, savedDocument, seed, defaultEvidence, baseRows]);
  const rows = useMemo(() => baseRows.map(row => form.edits[row.key] ? { ...row, ...form.edits[row.key] } : row), [baseRows, form.edits]);
  const formDirty = rows.length !== savedRows.length || rows.some((row, index) => row.key !== savedRows[index].key || !sameFields(row, savedRows[index]));
  const dirty = (showForm ? formDirty : text !== savedText) || points !== savedPoints || !!pending.price || !!pending.conversion || restoreFailed;
  const writeBlocked = blocked || restoreFailed;
  useEffect(() => onStateChange({ dirty, pending: !!pending.price || !!pending.conversion || restoreFailed }), [dirty, pending.price, pending.conversion, restoreFailed, onStateChange]);
  useEffect(() => {
    if (!storageKey) return;
    try {
      const restored: Partial<Record<Kind, Pending>> = {};
      for (const kind of ["price", "conversion"] as const) {
        const value = browserStorage.readRaw("session", `${storageKey}:${kind}`);
        if (!value) continue;
        const item = JSON.parse(value) as Pending;
        if (item.kind !== kind || typeof item.body?.operation_id !== "string" || typeof item.text !== "string") throw new Error("invalid pending snapshot");
        restored[kind] = item;
        if (kind === "price") setText(item.text); else setPoints(item.text);
      }
      setPending(restored);
    } catch { setRestoreFailed(true); setError(t("The pending operation could not be restored. Check the original operation before trying again.")); }
  }, [storageKey, t]);
  const persist = (kind: Kind, value?: Pending) => {
    if (value) {
      if (!storageKey || !browserStorage.writeRaw("session", `${storageKey}:${kind}`, JSON.stringify(value))) {
        throw new ApiError({ code: "browser_storage_unavailable", message: "", scope: "settings", retryable: false });
      }
    } else browserStorage.removeRaw("session", `${storageKey}:${kind}`);
    setPending(current => ({ ...current, [kind]: value }));
  };
  const finish = async (item: Pending, result: PriceVersion | ConversionVersion) => {
    persist(item.kind);
    setCanResend(current => ({ ...current, [item.kind]: false }));
    if (item.kind === "price") { setSavedText(item.text); setReview(null); setForm({ seed: null, edits: {} }); setShowIssues(false); }
    else setSavedPoints(item.text);
    setNotice(current => ({ ...current, [item.kind]: `${t(item.kind === "price" ? "Price version saved" : "Conversion rule version saved")} · ${result.version}` }));
    setConfirm(null);
    try { await refreshCatalog(); } catch (cause) { setError(t(planErrorKey(cause, "Failed to load pricing versions"))); }
  };
  const submit = async (item: Pending) => {
    if (writeBlocked) return;
    const recovering = !!pending[item.kind];
    if (recovering && (!canResend[item.kind] || pending[item.kind]?.body.operation_id !== item.body.operation_id)) return;
    setCanResend(current => ({ ...current, [item.kind]: false }));
    setBusy(current => ({ ...current, [item.kind]: recovering ? "resend" : "save" })); setError("");
    let sent = false;
    try {
      if (!recovering) persist(item.kind, item);
      sent = true;
      const result = item.kind === "price" ? await savePriceVersion(item.body) : await saveConversionVersion(item.body);
      await finish(item, result);
    } catch (cause) {
      if (!recovering && (!sent || !operationIsUnknown(cause))) {
        persist(item.kind);
        setError(`${t("Changes did not take effect.")} ${t(planErrorKey(cause))}`);
      } else {
        setNotice(current => ({ ...current, [item.kind]: t(item.kind === "price" ? "Confirming price version result…" : "Confirming conversion rule result…") }));
        if (recovering) setError(t(planErrorKey(cause, "Unable to confirm operation")));
      }
      setConfirm(null);
    } finally { setBusy(current => ({ ...current, [item.kind]: null })); }
  };
  const query = async (item: Pending) => {
    setBusy(current => ({ ...current, [item.kind]: "query" })); setError("");
    try {
      const operation = await fetchPlanOperation(item.body.operation_id);
      if (operation.operation_id !== item.body.operation_id) return;
      if (operation.status === "complete" && operation.result && typeof operation.result.version === "string") {
        const result = operation.result as unknown as PriceVersion | ConversionVersion;
        if (item.kind === "price" ? "status" in result && ["ready", "draft"].includes(result.status) : "points_per_cny" in result && typeof result.points_per_cny === "string") await finish(item, result);
      } else if (operation.status === "unknown") {
        setCanResend(current => ({ ...current, [item.kind]: true }));
        setNotice(current => ({ ...current, [item.kind]: t("The result is still being confirmed. Query the original operation.") }));
      }
    } catch (cause) { setError(t(planErrorKey(cause, "Unable to confirm operation"))); }
    finally { setBusy(current => ({ ...current, [item.kind]: null })); }
  };
  const preview = async () => {
    if (!catalog) return;
    let documentText = text;
    if (showForm) {
      setShowIssues(true); setReview(null);
      if (!rows.some(row => row.enabled)) { setError(t("Set a price for at least one model before reviewing.")); return; }
      if (hasIssues(rows)) { setError(t("Fix the highlighted fields first.")); return; }
      documentText = JSON.stringify(buildDocument(rows, new Date()));
      setText(documentText);
    }
    setBusy(current => ({ ...current, price: "review" })); setError(""); setReview(null);
    try {
      try {
        const parsed: unknown = JSON.parse(documentText);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid JSON object");
      } catch { setError(t("Enter a valid JSON price document.")); return; }
      // Preserve duplicate keys and numeric spellings for the authoritative parser.
      const request = { base_price_version: catalog.latest_price_version, expected_revision: catalog.price_revision, document: documentText };
      setReview({ request, preview: await previewPricing(request) });
    } catch (cause) { setError(t(planErrorKey(cause))); }
    finally { setBusy(current => ({ ...current, price: null })); }
  };
  const changeRow = (row: PriceRow, patch: Partial<RowFields>) => {
    setForm(current => ({ ...current, edits: { ...current.edits, [row.key]: { ...pickFields(row), ...patch } } }));
    setReview(null); setError("");
  };
  const toJson = () => {
    const document = buildDocument(rows, new Date());
    const generated = (document.entries as unknown[]).length ? JSON.stringify(document, null, 2) : "";
    setText(generated);
    if (!formDirty) setSavedText(generated);
    setReview(null); setError(""); setMode("json");
  };
  const toForm = () => {
    let next: JsonRecord | null = null;
    if (text.trim()) {
      next = parseObject(text);
      if (!next) { setError(t("Enter a valid JSON price document.")); return; }
    }
    setForm({ seed: next, edits: {} });
    setReview(null); setError(""); setShowIssues(false); setMode("form");
  };
  const pointsValid = /^[0-9]{1,18}$/.test(points) && BigInt(points) > BigInt(0);
  const reviewCurrent = !!review && review.request.base_price_version === catalog?.latest_price_version && review.request.expected_revision === catalog?.price_revision;
  const confirmSave = () => {
    if (!catalog || !confirm || writeBlocked) return;
    if (confirm === "conversion") {
      if (!conversionReview || pending.conversion) return;
      void submit({ kind: "conversion", text: conversionReview.points_per_cny, body: { operation_id: randomUuid(), ...conversionReview } });
    } else if (review && reviewCurrent && !pending.price && (confirm === "draft" || !review.preview.blockers.length)) {
      void submit({ kind: "price", text, body: { ...review.request, operation_id: randomUuid(), preview_digest: review.preview.preview_digest, save_as: confirm } });
    }
  };
  const pendingRow = (kind: Kind) => {
    const item = pending[kind];
    // 头一次发送还在路上时先不出这块面板，结果不明才显示（和套餐页同一条规矩）。
    if (!item || busy[kind] === "save") return null;
    return <InlineAlert tone="warning" aria-live="polite" className="dt-detail-in">
      <p>{t("The result is still being confirmed. Query the original operation.")}</p>
      <p className="mt-1 break-all text-xs">{item.body.operation_id}</p>
      <div className="mt-3 flex flex-wrap gap-2"><ActionButton disabled={!!busy[kind]} loading={busy[kind] === "query"} onClick={() => void query(item)}>{t("Confirm original result")}</ActionButton><ActionButton variant="secondary" disabled={!!busy[kind] || !canResend[kind]} loading={busy[kind] === "resend"} onClick={() => void submit(item)}>{t("Resend the same operation")}</ActionButton></div>
    </InlineAlert>;
  };
  if (!active) return null;
  const entries = review?.preview.document.entries;
  const baseDocument = review && catalog?.price_versions.find(version => version.version === review.request.base_price_version)?.document;
  const differenceSummary = (kind: "added" | "changed" | "missing" | "mapping_changed") => review?.preview.differences[kind].map((identity, index) => {
    const previous = findEntry(baseDocument, identity.profile_id, identity.model_id);
    const current = findEntry(review.preview.document, identity.profile_id, identity.model_id);
    return <div key={index} className="break-words [overflow-wrap:anywhere]"><p>{identity.profile_id} / {identity.model_id}</p><p className="text-xs text-muted-foreground">{entrySummary(baseDocument, previous, t)} → {entrySummary(review.preview.document, current, t)}</p></div>;
  });
  const confirmBusy = confirm === "conversion" ? !!busy.conversion : !!busy.price;
  const locked = writeBlocked || !!busy.price || !!pending.price;
  return <section ref={sectionRef} hidden={!active} className="animate-overlay-in min-w-0 scroll-mt-4" aria-label={t("CNY cost prices")}>
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 basis-72"><h2 className={ROW_TITLE}>{t("CNY cost prices")}</h2><p className={cn(ROW_TEXT, "mt-1")}>{t("Price versions, conversion rules and plan templates are saved separately. Existing entitlements do not change.")}</p></div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={HEADER_BUTTON} disabled={!!busy.price || !!busy.conversion} onClick={() => { void loadModels(); void refreshCatalog().catch(cause => setError(t(planErrorKey(cause, "Failed to load pricing versions")))); }}>{t("Refresh pricing versions")}</button>
        <button type="button" className={HEADER_BUTTON} disabled={!!pending.price || !!pending.conversion} onClick={onBack}>{t("Return to plan draft")}</button>
      </div>
    </div>
    {error && <div ref={errorRef} className="dt-detail-in mb-4 scroll-mt-4"><InlineAlert tone="danger">{error}</InlineAlert></div>}
    {!catalog && <InlineAlert tone="warning" className="mb-4">{t("Pricing versions are unavailable. Refresh before saving.")}</InlineAlert>}
    <section className="min-w-0" aria-label={t("Price versions")}><SettingSection title={t("Price versions")}><div className={cn(SECTION_BODY, "space-y-4")}>
      <p className={cn(ROW_TEXT, "break-all")}>{t("Current ready price version")}: {catalog?.current_price_version ?? "—"} · {t("Latest saved price version")}: {catalog?.latest_price_version ?? "—"}</p>
      <SegmentedButtons label={t("Price entry method")} disabled={locked} value={mode}
        options={[{ value: "form", label: t("Price form") }, { value: "json", label: t("JSON (advanced)") }]}
        onChange={next => { if (next === "form") toForm(); else if (showForm) toJson(); else setMode("json"); }} />
      {mode === "form" && !models && !modelsFailed && <div role="status" aria-label={t("Loading the model list…")} className="space-y-3"><Skeleton className="h-40 rounded-xl" /><Skeleton className="h-40 rounded-xl" /></div>}
      {mode === "form" && !models && modelsFailed && <InlineAlert tone="warning">{t("The model list could not be loaded, so the form is unavailable. Refresh, or use the JSON view.")}</InlineAlert>}
      <fieldset disabled={locked || !catalog} className="space-y-4">
        {showForm && <PriceForm rows={rows} showIssues={showIssues} onChange={changeRow} />}
        {showJson && <>
        <Field label={t("JSON price file")} hint={t("Import a JSON file or paste its contents. No supplier request is made.")}><input type="file" accept=".json,application/json" className={FILE_CLASS} onChange={event => {
          const file = event.target.files?.[0]; if (!file) return;
          void file.text().then(value => { setText(value); setReview(null); setError(""); }).catch(() => setError(t("Unable to read the JSON file.")));
        }} /></Field>
        <Field label={t("JSON price document")} hint={t("Use schema_version 1, currency CNY, unit 1M_tokens and entries with source, binding and all five category states.")}><textarea rows={12} className={`${inputClass} min-w-0 resize-y`} value={text} spellCheck={false} onChange={event => { setText(event.target.value); setReview(null); }} /></Field>
        </>}
        <ActionButton disabled={showForm ? false : !text.trim()} loading={busy.price === "review"} onClick={() => void preview()}>{t("Validate and review price differences")}</ActionButton>
      </fieldset>
      {review && <div className="min-w-0 space-y-4" aria-label={t("Price review")}>
        {!reviewCurrent && <InlineAlert tone="warning">{t("Pricing versions changed. Refresh and preview again before saving.")}</InlineAlert>}
        <InlineAlert tone={review.preview.blockers.length ? "warning" : "success"} aria-live="polite">{t(review.preview.blockers.length ? "Draft only: resolve the listed blockers before generating plan rates." : "Price document ready for review")}</InlineAlert>
        {review.preview.blockers.length > 0 && <ul className={cn(ROW_TEXT, "space-y-2")} aria-label={t("Price blockers")}>{review.preview.blockers.map((item, index) => <li key={index} className="break-words [overflow-wrap:anywhere]"><span>{item.path}</span>: {item.reason}</li>)}</ul>}
        <dl className="grid min-w-0 gap-4 md:grid-cols-2">{(["added", "changed", "missing", "mapping_changed"] as const).map(kind => <div key={kind} className="min-w-0"><dt className={META_TEXT}>{t(`Price difference: ${kind}`)}</dt><dd className="mt-1 space-y-2 text-[13px]">{review.preview.differences[kind].length ? differenceSummary(kind) : "—"}</dd></div>)}</dl>
        {Array.isArray(entries) && <div className="space-y-3 text-[13px] leading-relaxed" aria-label={t("Price sources")}>{entries.map((entry: Record<string, unknown>, index) => <div key={index} className={cn(HAIRLINE, "min-w-0 pt-3 [overflow-wrap:anywhere]")}><p>{String(entry.profile_id ?? "—")} / {String(entry.model_id ?? "—")} · {String(entry.supplier_model ?? "—")}</p><p>{t("Price source")}: {String(entry.source_url ?? "—")}</p><p>{t("Checked at")}: {String(entry.checked_at ?? "—")} · {t("Effective from")}: {String(entry.effective_from ?? "—")} · {t("Effective until")}: {String(entry.effective_until ?? "—")}</p><p>{t("Billing time basis")}: {String(entry.billing_time_basis ?? "—")}</p></div>)}</div>}
        <details className={FOLD}><summary className={FOLD_TITLE}>{t("Normalized price document")}</summary><pre className="mt-3 min-w-0 whitespace-pre-wrap break-words font-mono text-xs [overflow-wrap:anywhere]">{JSON.stringify(review.preview.document, null, 2)}</pre></details>
        <div className="flex flex-wrap gap-2"><ActionButton disabled={locked || !reviewCurrent || !!review.preview.blockers.length} onClick={() => setConfirm("ready")}>{t("Save price version")}</ActionButton><ActionButton variant="secondary" disabled={locked || !reviewCurrent} onClick={() => setConfirm("draft")}>{t("Save draft version")}</ActionButton></div>
      </div>}
      {notice.price && <InlineAlert tone={busy.price || pending.price ? "info" : "success"} className="break-words [overflow-wrap:anywhere]">{notice.price}</InlineAlert>}{pendingRow("price")}
      <details className={FOLD}><summary className={FOLD_TITLE}>{t("Saved price versions")}</summary>{catalog?.price_versions.map(version => <details key={version.version} className="mt-2"><summary className="cursor-pointer break-words text-[13px] [overflow-wrap:anywhere]">{version.version} · {t(version.status === "ready" ? "Ready" : "Draft")} · {version.saved_at}</summary><p className={cn(META_TEXT, "mt-2")}>{t("Saved price document")}</p><pre className="mt-2 min-w-0 whitespace-pre-wrap break-words font-mono text-xs [overflow-wrap:anywhere]">{JSON.stringify(version.document, null, 2)}</pre></details>)}</details>
    </div></SettingSection></section>
    <section className="min-w-0" aria-label={t("Conversion rules")}><SettingSection title={t("Conversion rules")} description={t("N is points per CNY yuan for future plan rates. It is not the plan sale price or an exchange balance.")}><div className={cn(SECTION_BODY, "space-y-4")}>
      <p className={cn(ROW_TEXT, "break-all")}>{t("Current conversion version")}: {catalog?.current_conversion_version ?? "—"}</p>
      {!catalog?.current_conversion_version && <InlineAlert tone="warning">{t("No conversion rule is set. Prices can be saved; plan rates cannot be generated.")}</InlineAlert>}
      <Field label={t("Points per CNY yuan (N)")} hint={t("Enter an explicit positive integer, up to 18 digits. No default is applied.")}><input inputMode="numeric" pattern="[0-9]{1,18}" className={inputClass} disabled={writeBlocked || !!busy.conversion || !!pending.conversion || !catalog} value={points} onChange={event => setPoints(event.target.value)} /></Field>
      <ActionButton disabled={writeBlocked || !!busy.conversion || !!pending.conversion || !catalog || !pointsValid} onClick={() => { if (!catalog) return; setConversionReview({ base_conversion_version: catalog.current_conversion_version, expected_revision: catalog.conversion_revision, points_per_cny: points }); setConfirm("conversion"); }}>{t("Save conversion rule version")}</ActionButton>
      {notice.conversion && <InlineAlert tone={busy.conversion || pending.conversion ? "info" : "success"} className="break-words [overflow-wrap:anywhere]">{notice.conversion}</InlineAlert>}{pendingRow("conversion")}
      <details className={FOLD}><summary className={FOLD_TITLE}>{t("Saved conversion rules")}</summary>{catalog?.conversion_versions.map(version => <p key={version.version} className={cn(ROW_TEXT, "mt-2 break-words [overflow-wrap:anywhere]")}>{version.version} · {t("Points per CNY yuan (N)")}: {version.points_per_cny} · {version.saved_at}</p>)}</details>
    </div></SettingSection></section>
    <Dialog open={!!confirm} title={t(confirm === "conversion" ? "Confirm conversion rule version" : confirm === "draft" ? "Confirm draft price version" : "Confirm ready price version")} onClose={() => setConfirm(null)} closeLabel={t("Close")} busy={confirmBusy} footer={<><Button data-autofocus variant="ghost" disabled={confirmBusy} onClick={() => setConfirm(null)}>{t("Return to review")}</Button><Button disabled={confirmBusy || writeBlocked} loading={confirmBusy} onClick={confirmSave}>{t("Confirm")}</Button></>}>
      <div className="text-sm leading-relaxed">
        <p>{t("This saves one immutable version. Return to the plan draft and save its next template version separately.")}</p>
        {confirm === "conversion" ? <p className="mt-3 break-all">{t("Points per CNY yuan (N)")}: {conversionReview?.points_per_cny} · {t("Current conversion version")}: {conversionReview?.base_conversion_version ?? "—"}</p> : <p className="mt-3 break-all">{t("Price version basis")}: {review?.request.base_price_version ?? "—"} · {t(confirm === "draft" ? "Draft" : "Ready")}</p>}
      </div>
    </Dialog>
  </section>;
}
