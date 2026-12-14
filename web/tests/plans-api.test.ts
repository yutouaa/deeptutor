import assert from "node:assert/strict";
import test from "node:test";
import { fetchMyPlan, formatPoints, operationIsUnknown, planErrorKey, saveTemplate, applyPlanAction, previewPlanAction, fetchPlanOperation, fetchPricing, previewPricing, savePriceVersion, saveConversionVersion, previewModelRates } from "../features/plans/api";
import { ApiError } from "../shared/api/errors";

test("points retain six decimal places and integers beyond float precision", () => {
  assert.equal(formatPoints("9007199254740993123456", "en-US"), "9,007,199,254,740,993.123456");
  assert.equal(formatPoints("1"), "0.000001");
  assert.equal(formatPoints("0"), "0");
  assert.equal(formatPoints(null), "—");
  assert.equal(formatPoints("not-loaded"), "—");
});
test("points follow the locale's separators, and a cached formatter gives the same answer twice", () => {
  assert.equal(formatPoints("1500000", "de-DE"), "1,5");
  assert.equal(formatPoints("1500000", "en-US"), "1.5");
  assert.equal(formatPoints("1234567000000", "de-DE"), "1.234.567");
  assert.equal(formatPoints("1234567000000", "de-DE"), formatPoints("1234567000000", "de-DE"));
});
test("only an explicit refusal is a known failure", () => {
  const error = (status: number) => new ApiError({ code: "fixture", message: "fixture", scope: "network", retryable: true, status });
  for (const status of [400, 401, 403, 409, 422, 429]) assert.equal(operationIsUnknown(error(status)), false);
  for (const status of [408, 500, 503]) assert.equal(operationIsUnknown(error(status)), true);
  assert.equal(operationIsUnknown(new TypeError("connection lost")), true);
});
test("management transport preserves exact decimal strings, CAS, and operation IDs", async () => {
  const original = globalThis.fetch;
  const sent: Array<{ url: string; body: any }> = [];
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ fixture: true }), { headers: { "Content-Type": "application/json" } });
  };
  try {
    const body = { operation_id: "same-operation", total_points: "9007199254740993.000001", price: "9007199254740993.00", currency: "CNY", expected_revision: 7, models: [{ profile_id: "profile", model_id: "tutor" }], pricing_ref: { price_version: "price-1", conversion_version: "conversion-1", expected_price_revision: 1, expected_conversion_revision: 1, rate_preview_digest: "server-generated" } };
    await saveTemplate(body); await saveTemplate(body);
    assert.deepEqual(sent[0].body, body); assert.deepEqual(sent[1].body, body);
    await previewPlanAction({ action: "upgrade", account_id: "student", template_id: "higher", version: 3 });
    await applyPlanAction({ action: "upgrade", operation_id: "upgrade-id", period_id: "original", expected_revision: 8 });
    assert.equal(sent[3].body.period_id, "original");
    assert.equal(sent[3].body.expected_revision, 8);
    await fetchPlanOperation("original/id");
    assert.equal(new URL(sent[4].url, "http://fixture.local").pathname, "/api/plans/operations/original%2Fid");
  } finally { globalThis.fetch = original; }
});

test("the plan-local error_code alias reaches ApiError.code without changing HTTP unknown semantics", async () => {
  const original = globalThis.fetch;
  try {
    for (const status of [401, 403, 409, 429, 503]) {
      globalThis.fetch = async () => new Response(JSON.stringify({ detail: {
        code: "revision_conflict", error_code: "revision_conflict", message: "PRIVATE_PROVIDER_ERROR_SENTINEL",
      } }), { status, headers: { "Content-Type": "application/json" } });
      await assert.rejects(saveTemplate({ operation_id: "original-operation", price: "0.00", currency: "CNY" }), error => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.code, "revision_conflict");
        assert.equal(error.status, status);
        assert.equal(operationIsUnknown(error), status >= 500);
        assert.equal(planErrorKey(error), "The saved version changed. Refresh and review it before confirming again.");
        return true;
      });
    }
  } finally { globalThis.fetch = original; }
});

test("unrecognized plan errors have a safe fallback instead of server messages or inherited object keys", () => {
  for (const code of ["new_provider_error", "constructor", "__proto__"]) {
    const error = new ApiError({ code, message: "PRIVATE_PROVIDER_ERROR_SENTINEL", scope: "network", retryable: false, status: 409 });
    assert.equal(planErrorKey(error), "The plan operation could not be completed. Please retry.");
    assert.equal(planErrorKey(error, "Unable to confirm operation"), "Unable to confirm operation");
  }
  assert.equal(planErrorKey(new Error("PRIVATE_NETWORK_ERROR"), "Failed to load plans"), "Failed to load plans");
});

test("known management meter and account errors reuse their existing translated feedback", () => {
  for (const [code, key] of [
    ["meter_unavailable", "This model has no available trusted meter."],
    ["account_unavailable", "Unable to confirm account access."],
  ]) {
    const error = new ApiError({ code, message: "PRIVATE_SERVER_DIAGNOSTIC", scope: "network", retryable: false, status: 403 });
    assert.equal(planErrorKey(error), key);
  }
});

test("pricing transport keeps independent operation IDs, CAS and exact CNY/N strings", async () => {
  const original = globalThis.fetch;
  const sent: Array<{ url: string; body: any; method?: string; cache?: RequestCache }> = [];
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null, method: init?.method, cache: init?.cache });
    return new Response(JSON.stringify({ fixture: true }), { headers: { "Content-Type": "application/json" } });
  };
  try {
    await fetchPricing();
    const preview = { base_price_version: "draft-head", expected_revision: 9, document: '{"price_cny":"0.123456"}' };
    await previewPricing(preview);
    const priceSave = { ...preview, operation_id: "price-original", preview_digest: "checked-digest", save_as: "draft" as const };
    await savePriceVersion(priceSave); await savePriceVersion(priceSave);
    const conversion = { operation_id: "conversion-original", base_conversion_version: "conversion-old", expected_revision: 4, points_per_cny: "999999999999999999" };
    await saveConversionVersion(conversion);
    const rates = { price_version: "ready-version", conversion_version: "conversion-version", expected_price_revision: 9, expected_conversion_revision: 5, models: [{ profile_id: "p", model_id: "m" }] };
    await previewModelRates(rates);
    assert.equal(sent[0].cache, "no-store");
    assert.deepEqual(sent.slice(1).map(item => new URL(item.url, "http://fixture.local").pathname), ["preview", "versions", "versions", "conversions", "rates-preview"].map(path => `/api/plans/pricing/${path}`));
    assert.deepEqual(sent[1].body, preview);
    assert.deepEqual(sent[2].body, priceSave); assert.deepEqual(sent[3].body, priceSave);
    assert.deepEqual(sent[4].body, conversion);
    assert.deepEqual(sent[5].body, rates);
  } finally { globalThis.fetch = original; }
});

test("pricing errors use safe localized keys and retain HTTP refusal versus unknown semantics", () => {
  for (const code of ["pricing_invalid", "pricing_conflict", "pricing_unavailable", "binding_changed"]) {
    const error = new ApiError({ code, message: "PRIVATE_PROVIDER_CREDENTIAL_SENTINEL", scope: "network", retryable: false, status: 409 });
    assert.notEqual(planErrorKey(error), error.message);
    assert.notEqual(planErrorKey(error), "The plan operation could not be completed. Please retry.");
    assert.equal(operationIsUnknown(error), false);
  }
});

test("紧挨着发出的余额请求共用一次，隔开之后才发新的，带 signal 的不共用", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return new Response(JSON.stringify({ status: "active", n: calls }), { headers: { "Content-Type": "application/json" } });
  };
  try {
    const [a, b, c] = await Promise.all([fetchMyPlan(), fetchMyPlan(), fetchMyPlan()]);
    assert.equal(calls, 1);
    assert.deepEqual(a, b);
    assert.deepEqual(b, c);
    // 上一次结束后再取，必须是一次真正的新请求，余额刚变动时不能拿到旧数据。
    await fetchMyPlan();
    assert.equal(calls, 2);
    await Promise.all([fetchMyPlan(new AbortController().signal), fetchMyPlan()]);
    assert.equal(calls, 4);
  } finally { globalThis.fetch = original; }
});

test("共用的余额请求失败时，每个等着的人都拿到失败，下一次重新发", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({ detail: "boom" }), { status: 503, headers: { "Content-Type": "application/json" } });
  };
  try {
    const results = await Promise.allSettled([fetchMyPlan(), fetchMyPlan()]);
    assert.equal(calls, 1);
    assert.deepEqual(results.map((item) => item.status), ["rejected", "rejected"]);
    await Promise.allSettled([fetchMyPlan()]);
    assert.equal(calls, 2);
  } finally { globalThis.fetch = original; }
});
