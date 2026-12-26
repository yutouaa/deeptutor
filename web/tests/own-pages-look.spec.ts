// @vitest-environment node
import { readdirSync } from "node:fs";
import path from "node:path";
import { Linter } from "eslint";
import { describe, expect, it } from "vitest";
import plugin, { bareClass } from "../eslint/own-pages-plugin.mjs";
import { OFFICIAL_FEATURES, OWN_FEATURES } from "../eslint/own-pages.mjs";

/** 把一段代码交给一条规则，返回它报了几处。 */
function problems(rule: string, code: string): number {
  const found = new Linter().verify(
    code,
    [
      {
        files: ["**/*.tsx"],
        languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
        plugins: { "own-pages": plugin as never },
        rules: { [`own-pages/${rule}`]: "error" },
      },
    ],
    { filename: "page.tsx" },
  );
  expect(found.filter((message) => message.fatal)).toEqual([]);
  return found.length;
}

describe("自己写的页面和官方同一个样子（eslint/own-pages-plugin.mjs）", () => {
  it("features 下每个文件夹都归了类：自己的要查，官方的不查", () => {
    const folders = readdirSync(path.join(process.cwd(), "features"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    // 新加了一个功能：自己写的放进 OWN_FEATURES，官方带来的放进 OFFICIAL_FEATURES。
    expect(folders).toEqual([...OWN_FEATURES, ...OFFICIAL_FEATURES].sort());
  });

  it("去掉类名前面的条件再看", () => {
    expect(bareClass("sm:[@media(hover:hover)]:hover:bg-red-500/10")).toBe("bg-red-500/10");
    expect(bareClass("bg-[color:var(--x)]/50")).toBe("bg-[color:var(--x)]/50");
    expect(bareClass("[@media(hover:none)]:-my-3")).toBe("my-3");
  });

  it("字体：自己指定的报，写在常量和模板里也报", () => {
    expect(problems("inherited-font", '<h2 className="font-serif text-sm" />')).toBe(1);
    expect(problems("inherited-font", 'const TITLE = `md:font-mono ${size}`;')).toBe(1);
    expect(problems("inherited-font", '<p style={{ fontFamily: "Songti" }} />')).toBe(1);
    expect(problems("inherited-font", '<p className="font-medium" />; const s = t("a serif font");')).toBe(0);
    expect(problems("inherited-font", 'const s = t("Use at least one uppercase letter");')).toBe(0);
  });

  it("字号：只认官方设置页那几档", () => {
    expect(problems("text-size", '<h2 className="text-xl" />')).toBe(1);
    expect(problems("text-size", '<p className={cn("sm:text-[15px]", x)} />')).toBe(1);
    expect(problems("text-size", '<p className="text-[10px]" />')).toBe(1);
    expect(
      problems("text-size", '<p className="text-[12.5px] sm:text-[14px] text-sm text-[var(--foreground)]" />'),
    ).toBe(0);
    // 斜杠后面是行高：不算透明度，也不能拿它绕过字号。
    expect(problems("text-size", '<p className="text-[15px]/6 text-2xl/8" />')).toBe(2);
    expect(problems("text-size", '<p className="text-sm/6" />')).toBe(0);
    expect(problems("theme-color", '<p className="text-sm/6" />')).toBe(0);
  });

  it("颜色：写死的、不会生成样式的都报，主题里的不报", () => {
    expect(problems("theme-color", '<p className="text-red-600 dark:text-red-400" />')).toBe(1);
    expect(problems("theme-color", '<p className="hover:bg-[var(--muted)]/60" />')).toBe(1);
    expect(problems("theme-color", '<p className="border-[#eee]" />')).toBe(1);
    expect(problems("theme-color", '<p className="bg-primary/12" />')).toBe(1);
    expect(problems("theme-color", '<p className="bg-white text-black" />')).toBe(1);
    expect(
      problems(
        "theme-color",
        '<p className="bg-muted/60 text-destructive border-border/60 bg-[color-mix(in_srgb,var(--muted)_60%,transparent)] w-2/5" />',
      ),
    ).toBe(0);
  });

  it("页头和卡片：自己画的大标题、大圆角、阴影都报，只给读屏软件听的标题不报", () => {
    expect(problems("page-frame", '<h1 className="text-sm">x</h1>')).toBe(1);
    expect(problems("page-frame", '<h1 className="sr-only">x</h1>')).toBe(0);
    expect(problems("page-frame", '<div className="rounded-2xl border" />')).toBe(1);
    expect(problems("page-frame", '<div className="rounded-xl shadow-sm" />')).toBe(1);
    expect(problems("page-frame", '<div className="rounded-xl border transition-shadow" />')).toBe(0);
    // 换成方括号里写数字也一样；小图标的小圆角不算。
    expect(problems("page-frame", '<div className="rounded-[22px] bg-muted" />')).toBe(1);
    expect(problems("page-frame", '<div className="sm:rounded-t-[1rem]" />')).toBe(1);
    expect(problems("page-frame", '<div className="hover:[box-shadow:0_1px_2px_black] shadow-[0_1px_2px_black]" />')).toBe(1);
    expect(problems("page-frame", '<i className="rounded-[10px] rounded-[var(--dt-nav-radius)]" />')).toBe(0);
  });

  it("后台页面自己定宽度的报", () => {
    expect(problems("shell-width", '<div className="mx-auto max-w-5xl" />')).toBe(1);
    expect(problems("shell-width", '<div className="max-w-[1100px] px-6" />')).toBe(1);
    expect(problems("shell-width", '<p className="max-w-2xl" />')).toBe(0);
    expect(problems("shell-width", '<Loader2 className="mx-auto max-w-[9rem]" />')).toBe(0);
  });
});
