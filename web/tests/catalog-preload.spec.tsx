import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import CatalogPreloadScript from "@/components/CatalogPreloadScript";
import { LANGUAGE_STORAGE_KEY } from "@/context/app-shell-storage";

const root = process.cwd();
let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "dt-catalog-"));
  mkdirSync(join(home, ".next", "static", "chunks"), { recursive: true });
  vi.spyOn(process, "cwd").mockReturnValue(home);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("DEEPTUTOR_BUILT_DIST_DIR", ".next");
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
  localStorage.clear();
  document.head.replaceChildren();
});

const addCatalog = () =>
  writeFileSync(join(home, ".next", "static", "chunks", "catalog-zh.81bd29642debf5aa.js"), "");

function runScript() {
  const html = renderToStaticMarkup(<CatalogPreloadScript />);
  const source = /<script>(.*)<\/script>/s.exec(html)?.[1];
  if (source) new Function(source)();
  return [...document.head.querySelectorAll("link")].map((link) => [
    link.rel,
    link.as,
    link.getAttribute("href"),
  ]);
}

it("用中文的浏览器一开始就预先下载中文文案包", () => {
  addCatalog();
  localStorage.setItem(LANGUAGE_STORAGE_KEY, "zh");
  expect(runScript()).toEqual([
    ["preload", "script", "/_next/static/chunks/catalog-zh.81bd29642debf5aa.js"],
  ]);
});

it.each(["en", null])("界面语言是 %s 时不下载", (language) => {
  addCatalog();
  if (language) localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  expect(runScript()).toEqual([]);
});

it("找不到那个文件（开发模式、目录不对）时什么也不输出", () => {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, "zh");
  expect(renderToStaticMarkup(<CatalogPreloadScript />)).toBe("");
  addCatalog();
  vi.stubEnv("NODE_ENV", "development");
  expect(renderToStaticMarkup(<CatalogPreloadScript />)).toBe("");
});

it("i18n/core.ts 里的块名和这里找的是同一个", () => {
  const source = readFileSync(join(root, "i18n", "core.ts"), "utf8");
  expect(source).toContain('import(/* webpackChunkName: "catalog-zh" */ "@/locales/zh/app.json")');
});
