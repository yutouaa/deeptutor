"use client";

/* Hallmark · component: 套餐页价格核对工作区 · 复用原主题、字体及交互组件。 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { inputClass } from "@/components/settings/shared";
import { randomUuid } from "@/lib/random-uuid";
import { ApiError } from "@/shared/api/errors";
import { browserStorage } from "@/shared/storage";
import { Button, Dialog, Field, InlineAlert } from "@/shared/ui";
import { fetchPlanOperation, operationIsUnknown, planErrorKey, previewPricing, saveConversionVersion, savePriceVersion } from "./api";
import type { ConversionSaveRequest, ConversionVersion, PricePreview, PricePreviewRequest, PriceSaveRequest, PriceVersion, PricingIndex } from "./types";

type Kind = "price" | "conversion";
type Pending = { kind: "price"; body: PriceSaveRequest; text: string } | { kind: "conversion"; body: ConversionSaveRequest; text: string };
type JsonRecord = Record<string, unknown>;
type Props = {
  catalog: PricingIndex | null; storageKey: string; active: boolean; blocked: boolean;
  refreshCatalog: () => Promise<void>; onBack: () => void;
  onStateChange: (state: { dirty: boolean; pending: boolean }) => void;
};

const asRecord = (value: unknown): JsonRecord => value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
const documentEntries = (document: JsonRecord | null | undefined): JsonRecord[] => Array.isArray(document?.entries) ? document.entries.filter(entry => entry && typeof entry === "object" && !Array.isArray(entry)) as JsonRecord[] : [];
const findEntry = (document: JsonRecord | null | undefined, profileId: string, modelId: string) => documentEntries(document).find(entry => String(entry.profile_id ?? "") === profileId && String(entry.model_id ?? "") === modelId);
const categorySummary = (categories: unknown, t: (key: string) => string) => {
  const values = asRecord(categories);
  return ["input", "output", "cache_read", "cache_write", "reasoning"].map(category => {
    const item = asRecord(values[category]);
    const status = String(item.status ?? "unknown");
    const label = t(`Rate: ${category}`);
    if (status === "priced") return `${label}: ${status} ${String(item.price_cny ?? "—")} CNY`;
    if (status === "included") return `${label}: ${status} (${String(item.included_in ?? "—")})`;
    return `${label}: ${status}`;
  }).join(" · ");
};
const entrySummary = (document: JsonRecord | null | undefined, entry: JsonRecord | undefined, t: (key: string) => string) => {
  if (!entry) return "—";
  const pricing = asRecord(entry.pricing);
  const kind = String(pricing.kind ?? "unknown");
  if (kind === "daily_bands" && Array.isArray(pricing.bands)) {
    const bands = pricing.bands.map(band => {
      const value = asRecord(band);
      return `${String(value.start ?? "—")}–${String(value.end ?? "—")}: ${categorySummary(value.categories, t)}`;
    }).join(" · ");
    return `unit ${String(document?.unit ?? "—")}; ${kind}; ${bands || "unknown"}`;
  }
  return `unit ${String(document?.unit ?? "—")}; ${kind}; ${categorySummary(pricing.categories, t)}`;
};

export default function PricingWorkspace({ catalog, storageKey, active, blocked, refreshCatalog, onBack, onStateChange }: Props) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [savedText, setSavedText] = useState("");
  const [points, setPoints] = useState("");
  const [savedPoints, setSavedPoints] = useState("");
  const [review, setReview] = useState<{ request: PricePreviewRequest; preview: PricePreview } | null>(null);
  const [pending, setPending] = useState<Partial<Record<Kind, Pending>>>({});
  const [busy, setBusy] = useState<Partial<Record<Kind, boolean>>>({});
  const [canResend, setCanResend] = useState<Partial<Record<Kind, boolean>>>({});
  const [notice, setNotice] = useState<Partial<Record<Kind, string>>>({});
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<"ready" | "draft" | "conversion" | null>(null);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [conversionReview, setConversionReview] = useState<Omit<ConversionSaveRequest, "operation_id"> | null>(null);
  const dirty = text !== savedText || points !== savedPoints || !!pending.price || !!pending.conversion || restoreFailed;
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
    if (item.kind === "price") { setSavedText(item.text); setReview(null); }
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
    setBusy(current => ({ ...current, [item.kind]: true })); setError("");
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
    } finally { setBusy(current => ({ ...current, [item.kind]: false })); }
  };
  const query = async (item: Pending) => {
    setBusy(current => ({ ...current, [item.kind]: true })); setError("");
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
    finally { setBusy(current => ({ ...current, [item.kind]: false })); }
  };
  const preview = async () => {
    if (!catalog) return;
    setBusy(current => ({ ...current, price: true })); setError(""); setReview(null);
    try {
      try {
        const parsed: unknown = JSON.parse(text);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid JSON object");
      } catch { setError(t("Enter a valid JSON price document.")); return; }
      // Preserve duplicate keys and numeric spellings for the authoritative parser.
      const request = { base_price_version: catalog.latest_price_version, expected_revision: catalog.price_revision, document: text };
      setReview({ request, preview: await previewPricing(request) });
    } catch (cause) { setError(t(planErrorKey(cause))); }
    finally { setBusy(current => ({ ...current, price: false })); }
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
    return item && <div className="space-y-2 rounded-lg border border-border p-3">
      <p role="status" aria-live="polite">{t("The result is still being confirmed. Query the original operation.")}</p>
      <p className="break-all text-xs">{item.body.operation_id}</p>
      <div className="flex flex-wrap gap-2"><Button disabled={busy[kind]} onClick={() => void query(item)}>{t("Confirm original result")}</Button><Button variant="secondary" disabled={busy[kind] || !canResend[kind]} onClick={() => void submit(item)}>{t("Resend the same operation")}</Button></div>
    </div>;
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
  return <section hidden={!active} className="min-w-0 space-y-6" aria-label={t("CNY cost price import")}>
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">{t("CNY cost price import")}</h2><p className="mt-1 text-sm text-muted-foreground">{t("Price versions, conversion rules and plan templates are saved separately. Existing entitlements do not change.")}</p></div><Button variant="secondary" disabled={!!pending.price || !!pending.conversion} onClick={onBack}>{t("Return to plan draft")}</Button></div>
    {error && <InlineAlert tone="danger">{error}</InlineAlert>}
    {!catalog && <p role="status">{t("Pricing versions are unavailable. Refresh before saving.")}</p>}
    <Button variant="secondary" disabled={!!busy.price || !!busy.conversion} onClick={() => void refreshCatalog().catch(cause => setError(t(planErrorKey(cause, "Failed to load pricing versions"))))}>{t("Refresh pricing versions")}</Button>
    <section className="min-w-0 space-y-4" aria-label={t("Price versions")}>
      <p className="break-all text-sm">{t("Current ready price version")}: {catalog?.current_price_version ?? "—"} · {t("Latest saved price version")}: {catalog?.latest_price_version ?? "—"}</p>
      <fieldset disabled={writeBlocked || !!busy.price || !!pending.price || !catalog} className="space-y-4">
        <Field label={t("JSON price file")} hint={t("Import a JSON file or paste its contents. No supplier request is made.")}><input type="file" accept=".json,application/json" className={inputClass} onChange={event => {
          const file = event.target.files?.[0]; if (!file) return;
          void file.text().then(value => { setText(value); setReview(null); setError(""); }).catch(() => setError(t("Unable to read the JSON file.")));
        }} /></Field>
        <Field label={t("JSON price document")} hint={t("Use schema_version 1, currency CNY, unit 1M_tokens and entries with source, binding and all five category states.")}><textarea rows={12} className={`${inputClass} min-w-0 resize-y`} value={text} spellCheck={false} onChange={event => { setText(event.target.value); setReview(null); }} /></Field>
        <Button disabled={!text.trim()} loading={!!busy.price} onClick={() => void preview()}>{t("Validate and review price differences")}</Button>
      </fieldset>
      {review && <div className="min-w-0 space-y-4" aria-label={t("Price review")}>
        {!reviewCurrent && <InlineAlert tone="warning">{t("Pricing versions changed. Refresh and preview again before saving.")}</InlineAlert>}
        <p role="status" aria-live="polite">{t(review.preview.blockers.length ? "Draft only: resolve the listed blockers before generating plan rates." : "Price document ready for review")}</p>
        {review.preview.blockers.length > 0 && <ul className="space-y-2 text-sm" aria-label={t("Price blockers")}>{review.preview.blockers.map((item, index) => <li key={index} className="break-words [overflow-wrap:anywhere]"><span>{item.path}</span>: {item.reason}</li>)}</ul>}
        <dl className="grid min-w-0 gap-4 lg:grid-cols-2">{(["added", "changed", "missing", "mapping_changed"] as const).map(kind => <div key={kind} className="min-w-0"><dt className="font-medium">{t(`Price difference: ${kind}`)}</dt><dd className="mt-1 space-y-2 text-sm">{review.preview.differences[kind].length ? differenceSummary(kind) : "—"}</dd></div>)}</dl>
        {Array.isArray(entries) && <div className="space-y-3 text-sm" aria-label={t("Price sources")}>{entries.map((entry: Record<string, unknown>, index) => <div key={index} className="min-w-0 border-t border-border pt-3 [overflow-wrap:anywhere]"><p>{String(entry.profile_id ?? "—")} / {String(entry.model_id ?? "—")} · {String(entry.supplier_model ?? "—")}</p><p>{t("Price source")}: {String(entry.source_url ?? "—")}</p><p>{t("Checked at")}: {String(entry.checked_at ?? "—")} · {t("Effective from")}: {String(entry.effective_from ?? "—")} · {t("Effective until")}: {String(entry.effective_until ?? "—")}</p><p>{t("Billing time basis")}: {String(entry.billing_time_basis ?? "—")}</p></div>)}</div>}
        <details><summary className="cursor-pointer text-sm">{t("Normalized price document")}</summary><pre className="mt-3 min-w-0 whitespace-pre-wrap break-words font-mono text-xs [overflow-wrap:anywhere]">{JSON.stringify(review.preview.document, null, 2)}</pre></details>
        <div className="flex flex-wrap gap-2"><Button disabled={writeBlocked || !!busy.price || !!pending.price || !reviewCurrent || !!review.preview.blockers.length} onClick={() => setConfirm("ready")}>{t("Save price version")}</Button><Button variant="secondary" disabled={writeBlocked || !!busy.price || !!pending.price || !reviewCurrent} onClick={() => setConfirm("draft")}>{t("Save draft version")}</Button></div>
      </div>}
      {notice.price && <p role="status" className="break-words [overflow-wrap:anywhere]">{notice.price}</p>}{pendingRow("price")}
      <details className="space-y-2"><summary className="cursor-pointer text-sm">{t("Saved price versions")}</summary>{catalog?.price_versions.map(version => <details key={version.version}><summary className="cursor-pointer break-words text-sm [overflow-wrap:anywhere]">{version.version} · {t(version.status === "ready" ? "Ready" : "Draft")} · {version.saved_at}</summary><p className="mt-2 text-sm">{t("Saved price document")}</p><pre className="mt-2 min-w-0 whitespace-pre-wrap break-words font-mono text-xs [overflow-wrap:anywhere]">{JSON.stringify(version.document, null, 2)}</pre></details>)}</details>
    </section>
    <section className="min-w-0 space-y-4 border-t border-border pt-6" aria-label={t("Conversion rules")}>
      <h3 className="font-semibold">{t("Conversion rules")}</h3><p className="break-all text-sm">{t("Current conversion version")}: {catalog?.current_conversion_version ?? "—"}</p>
      <p className="text-sm text-muted-foreground">{t("N is points per CNY yuan for future plan rates. It is not the plan sale price or an exchange balance.")}</p>
      {!catalog?.current_conversion_version && <p role="status">{t("No conversion rule is set. Prices can be saved; plan rates cannot be generated.")}</p>}
      <Field label={t("Points per CNY yuan (N)")} hint={t("Enter an explicit positive integer, up to 18 digits. No default is applied.")}><input inputMode="numeric" pattern="[0-9]{1,18}" className={inputClass} disabled={writeBlocked || !!busy.conversion || !!pending.conversion || !catalog} value={points} onChange={event => setPoints(event.target.value)} /></Field>
      <Button disabled={writeBlocked || !!busy.conversion || !!pending.conversion || !catalog || !pointsValid} onClick={() => { if (!catalog) return; setConversionReview({ base_conversion_version: catalog.current_conversion_version, expected_revision: catalog.conversion_revision, points_per_cny: points }); setConfirm("conversion"); }}>{t("Save conversion rule version")}</Button>
      {notice.conversion && <p role="status" className="break-words [overflow-wrap:anywhere]">{notice.conversion}</p>}{pendingRow("conversion")}
      <details><summary className="cursor-pointer text-sm">{t("Saved conversion rules")}</summary>{catalog?.conversion_versions.map(version => <p key={version.version} className="break-words text-sm [overflow-wrap:anywhere]">{version.version} · {t("Points per CNY yuan (N)")}: {version.points_per_cny} · {version.saved_at}</p>)}</details>
    </section>
    <Dialog open={!!confirm} title={t(confirm === "conversion" ? "Confirm conversion rule version" : confirm === "draft" ? "Confirm draft price version" : "Confirm ready price version")} onClose={() => setConfirm(null)} closeLabel={t("Close")} busy={confirmBusy} footer={<><Button data-autofocus variant="secondary" disabled={confirmBusy} onClick={() => setConfirm(null)}>{t("Return to review")}</Button><Button disabled={confirmBusy || writeBlocked} loading={confirmBusy} onClick={confirmSave}>{t("Confirm")}</Button></>}>
      <p>{t("This saves one immutable version. Return to the plan draft and save its next template version separately.")}</p>
      {confirm === "conversion" ? <p className="mt-3 break-all">{t("Points per CNY yuan (N)")}: {conversionReview?.points_per_cny} · {t("Current conversion version")}: {conversionReview?.base_conversion_version ?? "—"}</p> : <p className="mt-3 break-all">{t("Price version basis")}: {review?.request.base_price_version ?? "—"} · {t(confirm === "draft" ? "Draft" : "Ready")}</p>}
    </Dialog>
  </section>;
}
