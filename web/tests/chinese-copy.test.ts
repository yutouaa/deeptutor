import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const source = (relative: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relative), "utf8");

test("Chinese catalog translates product labels and preserves placeholders", () => {
  const en = JSON.parse(source("locales/en/app.json")) as Record<string, string>;
  const zh = JSON.parse(source("locales/zh/app.json")) as Record<string, string>;

  assert.equal(zh["language.english"], "英语");
  assert.equal(zh["language.french"], "法语");
  assert.equal(zh["Co-writer"], "协作写作");
  assert.equal(zh["User prompt"], "用户提示词");
  assert.equal(zh["an LLM model"], "一个 LLM 模型");
  assert.match(zh["Your account doesn't have {{model}} assigned yet. Please contact your administrator to get access."], /\{\{model\}\}/);
  assert.match(en["Your account doesn't have {{model}} assigned yet. Please contact your administrator to get access."], /\{\{model\}\}/);
});

test("Chinese UI routes language labels and usage units through i18n", () => {
  const partner = source("app/(workspace)/partners/new/page.tsx");
  const configure = source("components/partners/PartnerConfigure.tsx");
  const replyLanguage = source("components/partners/PartnerReplyLanguageSelect.tsx");
  const usage = source("features/settings/sections/UsageSettingsSection.tsx");
  const gate = source("components/access/RequireCapability.tsx");
  const zh = JSON.parse(source("locales/zh/app.json")) as Record<string, string>;

  // 伙伴向导和配置页共用 PartnerReplyLanguageSelect：语言名用各自的母语写法，
  // 「自动」那一项走目录，不再在页面里写死英文。
  assert.match(partner, /<PartnerReplyLanguageSelect/);
  assert.match(configure, /<PartnerReplyLanguageSelect/);
  assert.match(replyLanguage, /t\("Auto \(\{\{value\}\}\)"/);
  assert.equal(zh["Auto ({{value}})"], "自动（{{value}}）");
  assert.match(usage, /t\('tokens'\)/);
  assert.match(gate, /CAPABILITY_LABEL\[capability\]/);
  assert.doesNotMatch(partner, /<option value="en">English<\/option>/);
  assert.doesNotMatch(configure, /<option value="en">English<\/option>/);
});
