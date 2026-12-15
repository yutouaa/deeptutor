import { describe, expect, it } from "vitest";
import { buildDocument, fieldsFromEntry, normalizePrice, rowIssues, rowsFor, type PriceRow } from "@/features/plans/price-form";
import type { PricingModelOption } from "@/features/plans/types";

const entry = (overrides: Record<string, unknown> = {}) => ({
  provider_name: "openai", profile_id: "relay", model_id: "flash", supplier_model: "deepseek-v4-flash",
  source_url: "https://example.invalid/prices", checked_at: "2026-12-01T08:00:00Z", effective_from: "2026-12-01T00:00:00Z", effective_until: null,
  billing_time_basis: "request_start", billing_time_basis_source: "fixture",
  pricing: { kind: "flat", categories: {
    input: { status: "priced", price_cny: "2.000000" }, output: { status: "priced", price_cny: "8.000000" },
    cache_read: { status: "priced", price_cny: "0.040000" },
    cache_write: { status: "not_applicable", contract_evidence: "no separate fee" },
    reasoning: { status: "included", included_in: "output", contract_evidence: "no separate fee" },
  } },
  ...overrides,
});
const saved = (...entries: unknown[]) => ({ schema_version: 1, currency: "CNY", unit: "1M_tokens", entries });
const model = (id: string, extra: Partial<PricingModelOption> = {}): PricingModelOption => ({
  profile_id: "relay", model_id: id, model_name: id.toUpperCase(), profile_name: "Relay", provider_name: "openai", supplier_model: `supplier-${id}`, reason: "", ...extra,
});
const NOW = new Date("2026-12-15T23:59:30.250Z");
const entries = (document: Record<string, unknown>) => document.entries as Record<string, unknown>[];
const find = (rows: PriceRow[], id: string) => rows.find(row => row.model_id === id)!;

describe("normalizePrice", () => {
  it.each([["2", "2.000000"], ["0.04", "0.040000"], ["007.5", "7.500000"], [" 8.123456 ", "8.123456"], ["0", "0.000000"]])("%s -> %s", (input, output) => {
    expect(normalizePrice(input)).toBe(output);
  });
  it.each(["", "-1", "1.1234567", ".5", "1.", "1e3", "NaN", "1,5", "¥2", "1234567890123456789"])("rejects %j", input => {
    expect(normalizePrice(input)).toBeNull();
  });
});

describe("price form rows", () => {
  it("reads a saved flat entry back into fields and regenerates it unchanged, whatever the clock says", () => {
    const base = entry({ model_id: "flash", supplier_model: "supplier-flash" });
    const rows = rowsFor([model("flash")], saved(base), null, "default");
    const row = find(rows, "flash");
    expect(row.enabled).toBe(true);
    expect(row.kept).toBeNull();
    expect(row.prices).toMatchObject({ input: "2.000000", output: "8.000000", cache_read: "0.040000" });
    expect(row.modes).toMatchObject({ cache_read: "priced", cache_write: "not_applicable", reasoning: "included" });
    expect(row.evidence).toBe("no separate fee");
    expect(entries(buildDocument(rows, NOW))).toEqual([base]);
  });

  it("gives a changed row the new time stamps and a UTC-midnight start that is never in the server's future", () => {
    const rows = rowsFor([model("flash")], saved(entry({ supplier_model: "supplier-flash" })), null, "default");
    const row = find(rows, "flash");
    const [next] = entries(buildDocument([{ ...row, prices: { ...row.prices, input: "2.5" } }], NOW));
    expect((next.pricing as { categories: Record<string, unknown> }).categories.input).toEqual({ status: "priced", price_cny: "2.500000" });
    expect(next.checked_at).toBe("2026-12-15T23:59:30Z");
    expect(next.effective_from).toBe("2026-12-15T00:00:00Z");
    expect(next.effective_until).toBeNull();
    expect(Date.parse(next.effective_from as string)).toBeLessThanOrEqual(NOW.getTime());
    expect(next.billing_time_basis_source).toBe("fixture");
  });

  it("starts a catalog model with no price as an empty, switched-off row and writes the binding the server gave", () => {
    const rows = rowsFor([model("flash"), model("pro")], saved(entry({ supplier_model: "supplier-flash" })), null, "As stated");
    const row = find(rows, "pro");
    expect(row.enabled).toBe(false);
    expect(row.evidence).toBe("As stated");
    expect(row.modes).toEqual({ input: "priced", output: "priced", cache_read: "included", cache_write: "included", reasoning: "included" });
    expect(entries(buildDocument(rows, NOW))).toHaveLength(1);
    const filled: PriceRow = { ...row, enabled: true, source_url: " https://example.invalid/pro ", prices: { ...row.prices, input: "1.5", output: "6" } };
    const [flash, pro] = entries(buildDocument([find(rows, "flash"), filled], NOW));
    expect(flash.model_id).toBe("flash");
    expect(pro).toMatchObject({ provider_name: "openai", profile_id: "relay", model_id: "pro", supplier_model: "supplier-pro", source_url: "https://example.invalid/pro", billing_time_basis: "request_start" });
    expect((pro.pricing as { categories: Record<string, unknown> }).categories).toEqual({
      input: { status: "priced", price_cny: "1.500000" }, output: { status: "priced", price_cny: "6.000000" },
      cache_read: { status: "included", included_in: "input", contract_evidence: "As stated" },
      cache_write: { status: "included", included_in: "input", contract_evidence: "As stated" },
      reasoning: { status: "included", included_in: "output", contract_evidence: "As stated" },
    });
  });

  it("a removed row drops out of the document and comes back with its old values when switched on again", () => {
    const rows = rowsFor([model("flash")], saved(entry({ supplier_model: "supplier-flash" })), null, "x");
    const row = find(rows, "flash");
    expect(entries(buildDocument([{ ...row, enabled: false }], NOW))).toHaveLength(0);
    const removed = rowsFor([model("flash")], saved(entry({ supplier_model: "supplier-flash" })), { ...saved(), entries: [] }, "x");
    expect(find(removed, "flash")).toMatchObject({ enabled: false, prices: { input: "2.000000" } });
  });

  it.each([
    ["time-of-day prices", { pricing: { kind: "daily_bands", timezone: "UTC", bands: [] } }],
    ["an extra field", { note: "promo" }],
    ["a category reason", { pricing: { kind: "flat", categories: { ...entry().pricing.categories, input: { status: "priced", price_cny: "1.000000", reason: "promo" } } } }],
    ["a cache read folded into the output", { pricing: { kind: "flat", categories: { ...entry().pricing.categories, cache_read: { status: "included", included_in: "output", contract_evidence: "x" } } } }],
  ])("keeps an entry with %s exactly as it is", (_name, overrides) => {
    const base = entry({ supplier_model: "supplier-flash", ...overrides });
    expect(fieldsFromEntry(base)).toBeNull();
    const rows = rowsFor([model("flash")], saved(base), null, "x");
    expect(find(rows, "flash").kept).toEqual(base);
    expect(entries(buildDocument(rows, NOW))).toEqual([base]);
  });

  it("keeps each category's own saved basis until the admin writes one basis for all", () => {
    const categories = { ...entry().pricing.categories, reasoning: { status: "included", included_in: "output", contract_evidence: "reasoning is a subset of output" } };
    const base = entry({ supplier_model: "supplier-flash", pricing: { kind: "flat", categories } });
    const row = find(rowsFor([model("flash")], saved(base), null, "x"), "flash");
    expect(row.kept).toBeNull();
    expect(row.evidence).toBe("");
    expect(row.evidenceBy).toEqual({ cache_write: "no separate fee", reasoning: "reasoning is a subset of output" });
    expect(entries(buildDocument([row], NOW))).toEqual([base]);
    expect(rowIssues(row)).toEqual({});
    const [replaced] = entries(buildDocument([{ ...row, evidence: "per the price page" }], NOW));
    const written = (replaced.pricing as { categories: Record<string, { contract_evidence?: string }> }).categories;
    expect([written.cache_write.contract_evidence, written.reasoning.contract_evidence]).toEqual(["per the price page", "per the price page"]);
    // 把缓存读也改成「并入输入」：它没有原话可沿用，必须写依据。
    expect(rowIssues({ ...row, modes: { ...row.modes, cache_read: "included" } })).toEqual({ evidence: "Say where this comes from." });
  });

  it("keeps a saved row whose model left the catalog, and one the server cannot bind", () => {
    const gone = entry({ model_id: "gone", supplier_model: "old" });
    const blocked = entry({ model_id: "blocked", supplier_model: "supplier-blocked" });
    const rows = rowsFor([model("blocked", { provider_name: "", supplier_model: "", reason: "The catalog model is unavailable" })], saved(gone, blocked), null, "x");
    expect(rows.map(row => [row.model_id, row.enabled, !!row.kept, row.reason !== ""])).toEqual([["blocked", true, true, true], ["gone", true, true, true]]);
    expect(entries(buildDocument(rows, NOW))).toEqual([blocked, gone]);
    expect(rowIssues(rows[0])).toEqual({});
  });

  it("reads a pasted JSON draft instead of the saved version but still measures 'unchanged' against the saved one", () => {
    const flash = entry({ supplier_model: "supplier-flash" });
    const draft = saved({ ...flash, source_url: "https://example.invalid/new" });
    const row = find(rowsFor([model("flash")], saved(flash), draft, "x"), "flash");
    expect(row.source_url).toBe("https://example.invalid/new");
    expect(row.base).toEqual(flash);
  });
});

describe("price form issues", () => {
  const base = (): PriceRow => ({ ...find(rowsFor([model("pro")], saved(), null, "As stated"), "pro"), enabled: true });
  it("lists every missing piece of an enabled, editable row", () => {
    expect(rowIssues(base())).toEqual({
      source_url: "Enter the web page the prices came from, starting with http:// or https://.",
      input: "Enter the price in yuan, with at most 6 decimals.", output: "Enter the price in yuan, with at most 6 decimals.",
    });
  });
  it("accepts a complete row and ignores rows that are switched off", () => {
    const row = base();
    expect(rowIssues({ ...row, source_url: "https://example.invalid/p", prices: { ...row.prices, input: "1", output: "2" } })).toEqual({});
    expect(rowIssues({ ...row, enabled: false })).toEqual({});
  });
  it.each(["ftp://example.invalid/p", "javascript:alert(1)", "https://user:pw@example.invalid/p", "example.invalid/p", ""])("rejects the source %j", source => {
    expect(rowIssues({ ...base(), source_url: source }).source_url).toBeDefined();
  });
  it("needs a basis whenever a category is not priced separately, and a price whenever it is", () => {
    const row = { ...base(), source_url: "https://example.invalid/p", prices: { ...base().prices, input: "1", output: "2" } };
    expect(rowIssues({ ...row, evidence: "  " })).toEqual({ evidence: "Say where this comes from." });
    const allPriced = { ...row, evidence: "", modes: { ...row.modes, cache_read: "priced", cache_write: "priced", reasoning: "priced" } } as PriceRow;
    expect(Object.keys(rowIssues(allPriced)).sort()).toEqual(["cache_read", "cache_write", "reasoning"]);
  });
});
