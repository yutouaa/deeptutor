import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { accountRoleLabelKey } from "../lib/account-role";

test("public account roles expose only administrator and student user", () => {
  assert.equal(accountRoleLabelKey("admin"), "Admin");
  assert.equal(accountRoleLabelKey("user"), "Student user");

  for (const language of ["en", "zh", "zh-tw", "de", "fr", "uk", "pl", "pt", "vi", "ja", "tr", "it", "hu", "ru"]) {
    const labels = JSON.parse(
      readFileSync(path.resolve(process.cwd(), `locales/${language}/app.json`), "utf8"),
    ) as Record<string, string>;
    assert.ok(labels["Student user"], `${language} is missing Student user`);
    assert.ok(labels.Admin, `${language} is missing Admin`);
  }
});
