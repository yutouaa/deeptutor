"use client";

/* Hallmark · component: 价格表单 · 每个目录模型一张卡，填价格、来源和依据；沿用设置页的输入框与按钮。 */
import Link from "next/link";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton, HEADER_BUTTON, inputClass, ROW_TEXT, ROW_TITLE, selectClass, subPanelClass } from "@/components/ui/page-kit";
import { cn, EmptyState, Field } from "@/shared/ui";
import { INCLUDED_IN, OPTIONAL_CATEGORIES, PRICE_CATEGORIES, rowIssues, type CategoryMode, type PriceCategory, type PriceRow, type RowFields } from "./price-form";
import { entrySummary } from "./pricing-summary";

type Props = {
  rows: PriceRow[];
  /** 点过「校对」之后才把填错的地方标红，免得一打开就满屏红字。 */
  showIssues: boolean;
  onChange: (row: PriceRow, patch: Partial<RowFields>) => void;
};

const modeLabel = (category: PriceCategory, mode: CategoryMode) =>
  mode === "priced" ? "Priced separately"
    : mode === "not_applicable" ? "Not used by this model"
      : INCLUDED_IN[category] === "output" ? "Billed at the output price" : "Billed at the input price";

export default function PriceForm({ rows, showIssues, onChange }: Props) {
  const { t } = useTranslation();
  return <div className="space-y-4">
    <p className={ROW_TEXT}>{t("Enter each model's prices as the supplier's price page lists them. The form writes the price document for you; nothing is saved until you review the differences.")}</p>
    {rows.length === 0 && <EmptyState compact title={t("No model is set up in the model catalog yet.")} action={<Link href="/settings/llm" className={HEADER_BUTTON}>{t("Open model settings")}</Link>} />}
    {rows.map(row => <PriceCard key={row.key} row={row} showIssues={showIssues} onChange={onChange} />)}
  </div>;
}

function PriceCard({ row, showIssues, onChange }: { row: PriceRow; showIssues: boolean } & Pick<Props, "onChange">) {
  const { t } = useTranslation();
  const id = useId();
  const issues = showIssues ? rowIssues(row) : {};
  const set = (patch: Partial<RowFields>) => onChange(row, patch);
  const message = (field: keyof typeof issues) => { const key = issues[field]; return key ? t(key) : undefined; };
  const title = <div className="min-w-0">
    <h3 className={cn(ROW_TITLE, "break-words [overflow-wrap:anywhere]")}>{row.label}{row.profile_name ? <span className="font-normal text-muted-foreground">{` · ${row.profile_name}`}</span> : null}</h3>
    {(row.provider_name || row.supplier_model) && <p className="break-all text-xs text-muted-foreground">{[row.provider_name, row.supplier_model].filter(Boolean).join(" · ")}</p>}
  </div>;
  const shell = (children: React.ReactNode, action?: React.ReactNode) => <section aria-label={row.label} className={cn(subPanelClass, "min-w-0 space-y-3 p-4")}>
    <div className="flex flex-wrap items-start justify-between gap-3">{title}{action}</div>
    {children}
  </section>;

  if (row.kept) {
    return shell(row.enabled
      ? <>
        <p className={ROW_TEXT}>{t(row.reason ? "This model cannot be priced now, so its saved price is kept as it is. Reason:" : "This price uses conditions the form cannot show, for example time-of-day prices. It is kept as it is; to change it, use the JSON view.")}{row.reason ? ` ${t(row.reason)}` : ""}</p>
        <p className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">{entrySummary({ unit: "1M_tokens" }, row.kept, t)}</p>
      </>
      : <p className={ROW_TEXT}>{t("Removed from the new version.")}</p>,
    <ActionButton variant="secondary" onClick={() => set({ enabled: !row.enabled })}>{t(row.enabled ? "Remove this price" : "Keep this price")}</ActionButton>);
  }
  if (row.reason) {
    return shell(<p className={ROW_TEXT}>{t("This model cannot be priced yet")}: {t(row.reason)}</p>);
  }
  if (!row.enabled) {
    return shell(<p className={ROW_TEXT}>{t("No price yet. A model without a price cannot be put in a plan.")}</p>,
      <ActionButton variant="secondary" onClick={() => set({ enabled: true })}>{t("Set a price")}</ActionButton>);
  }
  return shell(<>
    <Field label={t("Price source page")} hint={t("The supplier's price page. It is saved with the price so you can check it later.")} error={message("source_url")}>
      <input type="url" inputMode="url" className={inputClass} value={row.source_url} spellCheck={false} onChange={event => set({ source_url: event.target.value })} />
    </Field>
    <div className="space-y-3" role="group" aria-label={t("Prices")}>
      {PRICE_CATEGORIES.map(category => {
        const optional = OPTIONAL_CATEGORIES.includes(category);
        const mode = row.modes[category];
        const modeId = `${id}-${category}-mode`;
        return <div key={category} className="grid min-w-0 gap-1.5 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)] sm:items-start sm:gap-3">
          <label htmlFor={modeId} className="text-[13px] font-medium sm:pt-3">{t(`Price category: ${category}`)}</label>
          {optional
            ? <select id={modeId} className={selectClass} value={mode} onChange={event => set({ modes: { ...row.modes, [category]: event.target.value as CategoryMode } })}>
              {(["included", "priced", "not_applicable"] as const).map(option => <option key={option} value={option}>{t(modeLabel(category, option))}</option>)}
            </select>
            : <p id={modeId} className="hidden text-[13px] text-muted-foreground sm:block sm:pt-3">{t("Priced separately")}</p>}
          {mode === "priced"
            ? <div className="min-w-0">
              <div className="flex items-center gap-2">
                <input inputMode="decimal" className={inputClass} aria-label={`${t(`Price category: ${category}`)} · ${t("CNY per million tokens")}`} aria-invalid={issues[category] ? true : undefined} aria-describedby={issues[category] ? `${id}-${category}-error` : undefined} placeholder="0.00" value={row.prices[category]} onChange={event => set({ prices: { ...row.prices, [category]: event.target.value } })} />
                <span className="shrink-0 text-xs text-muted-foreground">{t("CNY per million tokens")}</span>
              </div>
              {issues[category] && <p id={`${id}-${category}-error`} className="mt-1 text-xs font-medium text-destructive">{message(category)}</p>}
            </div>
            : <p className="text-xs text-muted-foreground sm:pt-3">{mode === "not_applicable" ? t("If this kind of usage ever appears, metering for this model is switched off.") : t(INCLUDED_IN[category] === "output" ? "Counted as output tokens." : "Counted as input tokens.")}</p>}
        </div>;
      })}
    </div>
    {PRICE_CATEGORIES.some(category => row.modes[category] !== "priced") && <Field label={t("Basis for the choices above")} hint={t("Where it says that these kinds of usage are billed this way. It is saved with the price.")} error={message("evidence")}>
      <input className={inputClass} value={row.evidence} placeholder={Object.keys(row.evidenceBy).length ? t("Empty keeps each saved basis; type to use one basis for all.") : undefined} onChange={event => set({ evidence: event.target.value })} />
    </Field>}
  </>, <ActionButton variant="ghost" onClick={() => set({ enabled: false })}>{t("Remove this price")}</ActionButton>);
}
