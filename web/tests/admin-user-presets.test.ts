import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const adminApi = readFileSync(
  path.resolve(process.cwd(), "lib/admin-api.ts"),
  "utf8",
);
// The page and the components split out of it (list, cards, dialogs) are read as one.
const usersPage = [
  "app/(admin)/admin/users/page.tsx",
  "features/admin-users/UsersList.tsx",
  "features/admin-users/UserCard.tsx",
  "features/admin-users/CreateUserDialog.tsx",
  "features/admin-users/ImportUsersDialog.tsx",
]
  .map((file) => readFileSync(path.resolve(process.cwd(), file), "utf8"))
  .join("\n");
const grantEditor = readFileSync(
  path.resolve(process.cwd(), "features/multi-user/components/GrantEditor.tsx"),
  "utf8",
);
const en = JSON.parse(
  readFileSync(path.resolve(process.cwd(), "locales/en/app.json"), "utf8"),
) as Record<string, string>;
const zh = JSON.parse(
  readFileSync(path.resolve(process.cwd(), "locales/zh/app.json"), "utf8"),
) as Record<string, string>;

test("admin user creation sends the selected preset", () => {
  assert.match(
    adminApi,
    /export type AccountPreset = "standard" \| "learner" \| "custom"/,
  );
  assert.match(
    adminApi,
    /body: JSON\.stringify\(\{ username, password, preset, \.\.\.\(grade != null \? \{ grade \} : \{\}\) \}\)/,
  );
  assert.match(usersPage, /\["student", "standard", "learner", "custom"\]/);
  // 哪一个选中了，由共用的 SegmentedButtons 用 aria-pressed 告诉读屏软件。
  assert.match(usersPage, /<SegmentedButtons[^>]*value=\{preset\}/);
});

test("a new account is a student unless the administrator picks another type", () => {
  assert.match(adminApi, /export type AccountPreset = [^;]*"student"/);
  // The dialog is mounted fresh each time it opens, so its first value is what a new account gets.
  assert.match(usersPage, /useState<AccountPreset>\("student"\)/);
});

test("grant editing exposes the server-enforced learning policy controls", () => {
  assert.match(grantEditor, /learning_policy: conservativeLearningPolicy\(\)/);
  assert.match(grantEditor, /allowed_surfaces: \["chat", "reading"\]/);
  assert.match(grantEditor, /toggleReadingMaterial/);
  assert.match(grantEditor, /toggleReadingExtension/);
  assert.match(
    grantEditor,
    /checked=\{grant\.learning_policy\.reading\.allow_upload\}/,
  );
});

test("account preset copy is present in both supported locales", () => {
  const keys = [
    "Account preset",
    "Student",
    "Learner",
    "Preset: {{preset}}",
    "Learning policy",
    "Enable learning policy",
    "Age band",
    "Assigned reading materials",
    "Allow learner uploads",
    "Reading extensions",
  ];
  for (const key of keys) {
    assert.ok(key in en, `missing English key: ${key}`);
    assert.ok(key in zh, `missing Chinese key: ${key}`);
    assert.notEqual(en[key], "");
    assert.notEqual(zh[key], "");
  }
});
