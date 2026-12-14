import assert from "node:assert/strict";
import test from "node:test";
import { latestTemplates } from "../features/plans/latest-templates";
import { draftFromTemplate, freshDraft, isValidPrice, operationTemplates, templateSaveBody } from "../features/plans/plan-draft";
import { asRecord, categorySummary, documentEntries, entrySummary, findEntry } from "../features/plans/pricing-summary";
import type { TemplateVersion } from "../features/plans/types";

const POINT = 1_000_000;
const planTemplate = (overrides: Partial<TemplateVersion> = {}): TemplateVersion => ({
  template_id: "base", version: 1, revision: 4, kind: "plan", name: "  月卡  ", enabled: true, level: 2,
  total_units: String(800 * POINT), weekly_units: String(250.5 * POINT), grant_units: null, duration_days: 30,
  models: [{ profile_id: "relay", model_id: "flash", meter_id: "m1", rates_units: { input: "1000000" } }],
  price: "29.90", currency: "CNY",
  pricing_ref: { price_version: "p1", conversion_version: "c1", expected_price_revision: 1, expected_conversion_revision: 1, rate_preview_digest: "digest" },
  ...overrides,
});

test("a fresh draft is empty and enabled, for a plan or an add-on", () => {
  assert.deepEqual(freshDraft("plan"), {
    kind: "plan", name: "", enabled: true, level: "", total_points: "", weekly_points: "", duration_days: "",
    grant_points: "", models: [], price: "", pricing_ref: null,
  });
  assert.equal(freshDraft("addon").kind, "addon");
});

test("a saved template becomes form text: points without separators, models without rates", () => {
  const draft = draftFromTemplate(planTemplate());
  assert.equal(draft.total_points, "800");
  assert.equal(draft.weekly_points, "250.5");
  assert.equal(draft.grant_points, "");
  assert.equal(draft.level, "2");
  assert.equal(draft.duration_days, "30");
  assert.equal(draft.price, "29.90");
  assert.deepEqual(draft.models, [{ profile_id: "relay", model_id: "flash" }]);
  // Beyond float precision the digits survive.
  const big = draftFromTemplate(planTemplate({ total_units: "9007199254740993123456" }));
  assert.equal(big.total_points, "9007199254740993.123456");
});

test("a plan is saved with numbers for level and days, trimmed name and the revision it was based on", () => {
  const body = templateSaveBody(draftFromTemplate(planTemplate()), { template_id: "base", revision: 4 });
  assert.equal(body.name, "月卡");
  assert.equal(body.level, 2);
  assert.equal(body.duration_days, 30);
  assert.equal(body.total_points, "800");
  assert.equal(body.grant_points, null);
  assert.equal(body.currency, "CNY");
  assert.equal(body.template_id, "base");
  assert.equal(body.expected_revision, 4);
  assert.deepEqual(body.models, [{ profile_id: "relay", model_id: "flash" }]);
  assert.equal(body.pricing_ref?.rate_preview_digest, "digest");
});

test("a new template has no revision to guard, and an unset price is null, not zero", () => {
  const draft = { ...draftFromTemplate(planTemplate()), price: "" };
  const body = templateSaveBody(draft, null);
  assert.equal(body.template_id, null);
  assert.equal(body.expected_revision, null);
  assert.equal(body.price, null);
});

test("an add-on keeps only its fixed points: no level, days, models or price reference", () => {
  const draft = { ...freshDraft("addon"), name: "加油包", grant_points: "100", level: "9", duration_days: "9" };
  const body = templateSaveBody(draft, null);
  assert.equal(body.grant_points, "100");
  assert.equal(body.level, null);
  assert.equal(body.duration_days, null);
  assert.equal(body.total_points, null);
  assert.equal(body.weekly_points, null);
  assert.deepEqual(body.models, []);
  assert.equal(body.pricing_ref, null);
});

test("a price has at most two decimals and may be left unset", () => {
  for (const ok of ["", "0", "29", "29.9", "29.90", "0.01"]) assert.equal(isValidPrice(ok), true, ok);
  for (const bad of ["-1", "29.999", "1e3", "abc", "29.", ".5", " 5"]) assert.equal(isValidPrice(bad), false, bad);
});

test("only the newest version of each template is kept, in the order each first appeared", () => {
  const list = [
    planTemplate({ template_id: "a", version: 1 }),
    planTemplate({ template_id: "b", version: 1 }),
    planTemplate({ template_id: "a", version: 3 }),
    planTemplate({ template_id: "a", version: 2 }),
  ];
  const latest = latestTemplates(list);
  assert.deepEqual(latest.map((template) => `${template.template_id}:${template.version}`), ["a:3", "b:1"]);
  assert.equal(list.length, 4);
});

test("which templates an operation may use: add-ons for add-ons, plans for plans, higher plans for an upgrade", () => {
  const latest = [
    planTemplate({ template_id: "basic", level: 1 }),
    planTemplate({ template_id: "pro", level: 3 }),
    planTemplate({ template_id: "off", level: 5, enabled: false }),
    planTemplate({ template_id: "pack", kind: "addon", level: null }),
  ];
  const ids = (list: TemplateVersion[]) => list.map((template) => template.template_id);
  assert.deepEqual(ids(operationTemplates(latest, "activate", undefined)), ["basic", "pro"]);
  assert.deepEqual(ids(operationTemplates(latest, "addon", undefined)), ["pack"]);
  assert.deepEqual(ids(operationTemplates(latest, "upgrade", 1)), ["pro"]);
  assert.deepEqual(ids(operationTemplates(latest, "upgrade", 3)), []);
  // No plan in force: there is nothing to upgrade from.
  assert.deepEqual(ids(operationTemplates(latest, "upgrade", undefined)), []);
});

const t = (key: string) => key;
const flat = {
  kind: "flat",
  categories: {
    input: { status: "priced", price_cny: "0.12" },
    output: { status: "priced", price_cny: "0.2" },
    cache_read: { status: "unknown" },
    cache_write: { status: "not_applicable" },
    reasoning: { status: "included", included_in: "output" },
  },
};
const document = {
  unit: "1M_tokens",
  entries: [
    { profile_id: "relay", model_id: "flash", pricing: flat },
    null,
    "junk",
    { profile_id: "relay", model_id: "pro", pricing: { kind: "daily_bands", bands: [{ start: "00:00", end: "08:00", categories: flat.categories }] } },
  ],
};

test("a price document is read defensively: non-objects are ignored", () => {
  assert.deepEqual(asRecord(null), {});
  assert.deepEqual(asRecord([1]), {});
  assert.deepEqual(asRecord({ a: 1 }), { a: 1 });
  assert.equal(documentEntries(document).length, 2);
  assert.deepEqual(documentEntries(undefined), []);
  assert.equal(findEntry(document, "relay", "pro")?.model_id, "pro");
  assert.equal(findEntry(document, "relay", "missing"), undefined);
});

test("a price entry is summarised per category, with bands for a time-of-day price", () => {
  const categories = categorySummary(flat.categories, t);
  assert.match(categories, /Rate: input: priced 0\.12 CNY/);
  assert.match(categories, /Rate: reasoning: included \(output\)/);
  assert.match(categories, /Rate: cache_read: unknown/);

  assert.match(entrySummary(document, findEntry(document, "relay", "flash"), t), /^unit 1M_tokens; flat; Rate: input/);
  assert.match(entrySummary(document, findEntry(document, "relay", "pro"), t), /^unit 1M_tokens; daily_bands; 00:00–08:00: Rate: input/);
  assert.equal(entrySummary(document, undefined, t), "—");
});
