import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();

function filesBelow(relativeRoot: string): string[] {
  const result: string[] = [];
  const visit = (directory: string) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(target);
      else if (/\.(?:ts|tsx)$/.test(entry.name)) result.push(target);
    }
  };
  visit(path.join(root, relativeRoot));
  return result;
}

// 英文整包不能回到每个页面都要下载的根外壳里：应用代码只从 i18n/core 引入，
// 只有测试（和 i18n/init.ts 自己）可以拿到同步就位的英文。
test("application code never imports the eager-English i18n entry", () => {
  const violations = ["app", "components", "context", "features", "hooks", "i18n", "lib", "shared"]
    .flatMap(filesBelow)
    .filter((file) => path.relative(root, file) !== path.join("i18n", "init.ts"))
    .filter((file) =>
      /from\s+["'](?:@\/i18n\/init|\.\/init|\.\.\/i18n\/init)["']/.test(fs.readFileSync(file, "utf8")),
    )
    .map((file) => path.relative(root, file));
  assert.deepEqual(violations, []);
});

test("i18n core loads the English catalog on demand, not statically", () => {
  const source = fs.readFileSync(path.join(root, "i18n", "core.ts"), "utf8");
  assert.doesNotMatch(source, /^import .*locales\/en\/app\.json/m);
  assert.match(source, /import\("@\/locales\/en\/app\.json"\)/);
});

// core.ts 让中文不下载英文兜底，前提是中文把英文的每一条键都翻了。
test("the Chinese catalog covers every English key", () => {
  const read = (language: string) =>
    JSON.parse(fs.readFileSync(path.join(root, "locales", language, "app.json"), "utf8")) as Record<string, unknown>;
  const english = read("en");
  const chinese = read("zh");
  const missing = Object.keys(english).filter((key) => !(key in chinese));
  assert.deepEqual(missing.slice(0, 10), []);
});
