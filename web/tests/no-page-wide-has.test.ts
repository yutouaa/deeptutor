import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

// `main:has(…) 里面的任何东西` 这种写法，页面里随便哪儿变一下（输入框打一个字、回答来一段），
// 浏览器都要把整页样式重算一遍，长对话里每次几十毫秒。官方 modern.css 有八处，本 fork 改成了
// 「顶栏后面的兄弟」；合并官方更新时又带回来，就在这里红。
const root = process.cwd();
const cssFiles = ["app", "components", "features"].flatMap((folder) =>
  readdirSync(path.join(root, folder), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".css"))
    .map((file) => path.join(folder, file)),
);
const PAGE_WIDE_HAS = /(?<![\w-])(?:main|body|html|:root)(?:[.#[][^\s,{>+~]*?)?:has\(/;

test("样式里没有挂在整页外层上的 :has()", () => {
  assert.ok(cssFiles.length > 10);
  const found = cssFiles.flatMap((file) =>
    readFileSync(path.join(root, file), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ""))
      .split("\n")
      .flatMap((line, index) => (PAGE_WIDE_HAS.test(line) ? [`${file}:${index + 1} ${line.trim()}`] : [])),
  );
  assert.deepEqual(found, []);
});

test("认得出官方原来的写法，也不误伤别的 :has()", () => {
  assert.match('main:has(.dt-page-bar) [data-page-header]', PAGE_WIDE_HAS);
  assert.match(':root[data-ui-layout="modern"]:has(.x) a', PAGE_WIDE_HAS);
  assert.doesNotMatch(':root[data-ui-layout="modern"] .dt-composer-surface:has(textarea)', PAGE_WIDE_HAS);
  assert.doesNotMatch(".prose li:has(> input)", PAGE_WIDE_HAS);
});
