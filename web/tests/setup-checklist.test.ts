import assert from "node:assert/strict";
import test from "node:test";
import { buildSetupSteps, setupComplete } from "../features/plans/setup-checklist";

const plan = (template_id: string, version: number, enabled = true) => ({ template_id, version, kind: "plan" as const, enabled });
const addon = (template_id: string, version: number, enabled = true) => ({ template_id, version, kind: "addon" as const, enabled });

const READY = { sellableModels: 1, unsellableModels: 0, templates: [plan("base", 1)], students: 3, plansInForce: 2 };
const done = (input: Parameters<typeof buildSetupSteps>[0]) => buildSetupSteps(input).map((step) => step.done);

test("a fresh install has none of the four steps done and starts at the model settings", () => {
  const steps = buildSetupSteps({ sellableModels: 0, unsellableModels: 0, templates: [], students: 0, plansInForce: 0 });
  assert.deepEqual(steps.map((step) => step.id), ["model", "template", "student", "plan"]);
  assert.deepEqual(steps.map((step) => step.done), [false, false, false, false]);
  assert.equal(steps[0].href, "/settings/llm");
  assert.equal(setupComplete(steps), false);
});

test("models that exist but cannot be sold send the admin to the plans page, which says why", () => {
  const steps = buildSetupSteps({ ...READY, sellableModels: 0, unsellableModels: 2 });
  assert.equal(steps[0].done, false);
  assert.equal(steps[0].href, "/admin/plans");
});

test("every step is done once there is a sellable model, an enabled plan, a student and a plan in force", () => {
  const steps = buildSetupSteps(READY);
  assert.deepEqual(steps.map((step) => step.done), [true, true, true, true]);
  assert.equal(setupComplete(steps), true);
});

test("only an enabled plan template counts, not an add-on", () => {
  assert.equal(done({ ...READY, templates: [addon("topup", 1)] })[1], false);
  assert.equal(done({ ...READY, templates: [plan("base", 1, false)] })[1], false);
  assert.equal(done({ ...READY, templates: [plan("base", 1, false), addon("topup", 1)] })[1], false);
});

test("a template is judged by its newest version", () => {
  // The old version is still enabled, but the newest one was switched off.
  assert.equal(done({ ...READY, templates: [plan("base", 1, true), plan("base", 2, false)] })[1], false);
  // The newest version is enabled again.
  assert.equal(done({ ...READY, templates: [plan("base", 1, false), plan("base", 2, true)] })[1], true);
  // Another template that is enabled is enough, whatever happened to the first one.
  assert.equal(done({ ...READY, templates: [plan("base", 2, false), plan("extra", 1, true)] })[1], true);
});

test("students and plans in force are counted separately", () => {
  assert.deepEqual(done({ ...READY, students: 0, plansInForce: 0 }).slice(2), [false, false]);
  assert.deepEqual(done({ ...READY, students: 2, plansInForce: 0 }).slice(2), [true, false]);
});
