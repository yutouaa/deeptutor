import { render, waitFor } from "@testing-library/react";
import katex from "katex";
import { afterEach, describe, expect, it, vi } from "vitest";

import MarkdownRenderer from "@/components/common/MarkdownRenderer";
import { rehypeMathNode, renderMathHtml } from "@/components/common/MathNode";
import { initI18n } from "@/i18n/init";

initI18n("zh");

type Hast = {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: Hast[];
  value?: string;
};

const text = (value: string): Hast => ({ type: "text", value });
const element = (tagName: string, className: string[], children: Hast[]): Hast => ({
  type: "element", tagName, properties: { className }, children,
});

afterEach(() => vi.restoreAllMocks());

describe("rehypeMathNode", () => {
  it("replaces inline and block formulas with a node that carries only the TeX", () => {
    const inline = element("code", ["language-math", "math-inline"], [text("a^2")]);
    const block = element("pre", [], [element("code", ["language-math", "math-display"], [text("x+y")])]);
    const plain = element("code", ["language-js"], [text("let a = 1")]);
    const tree: Hast = {
      type: "root",
      children: [element("p", [], [text("设 "), inline]), block, element("pre", [], [plain])],
    };

    rehypeMathNode()(tree);

    const [paragraph, display, code] = tree.children!;
    expect(paragraph.children![1]).toMatchObject({
      tagName: "dt-math",
      properties: { dataTex: "a^2", dataDisplay: "false" },
    });
    expect(display).toMatchObject({
      tagName: "dt-math",
      properties: { dataTex: "x+y", dataDisplay: "true" },
    });
    // 普通代码块不动。
    expect(code.children![0]).toBe(plain);
  });
});

describe("renderMathHtml", () => {
  it("typesets a formula only once", () => {
    const spy = vi.spyOn(katex, "renderToString");
    const first = renderMathHtml("\\sqrt{cache-me-1}", false);
    const second = renderMathHtml("\\sqrt{cache-me-1}", false);
    expect(second).toBe(first);
    expect(spy).toHaveBeenCalledTimes(1);
    // 行内和块级是两种排版，不能共用一个缓存项。
    expect(renderMathHtml("\\sqrt{cache-me-1}", true)).not.toBe(first);
  });

  it("falls back to a red source span when KaTeX cannot typeset it", () => {
    vi.spyOn(katex, "renderToString").mockImplementation(() => {
      throw new Error('bad "tex" <b>');
    });
    const html = renderMathHtml("<oops>&", false);
    expect(html).toContain("katex-error");
    expect(html).toContain("&lt;oops&gt;&amp;");
    expect(html).toContain("bad &quot;tex&quot; &lt;b&gt;");
    expect(html).not.toContain("<oops>");
  });
});

describe("math in a streamed reply", () => {
  it("does not touch a finished formula when the reply grows", async () => {
    const first = "勾股定理：$c^2 = a^2 + b^2$ 成立。";
    const { container, rerender } = render(<MarkdownRenderer content={first} variant="prose" />);
    await waitFor(() => expect(container.querySelectorAll(".katex")).toHaveLength(1));
    const formula = container.querySelector(".katex");

    rerender(<MarkdownRenderer content={`${first}\n\n再看 $x = 5$ 这一步。`} variant="prose" />);
    await waitFor(() => expect(container.querySelectorAll(".katex")).toHaveLength(2));

    // 同一个 DOM 节点：公式没有被重建。
    expect(container.querySelectorAll(".katex")[0]).toBe(formula);
  });

  it("keeps a block formula in a block and an inline one inside its line", async () => {
    const { container } = render(
      <MarkdownRenderer content={"行内 $a$ 与块级：\n\n$$\nb^2\n$$\n\n结束"} variant="prose" />,
    );
    await waitFor(() => expect(container.querySelectorAll(".katex")).toHaveLength(2));
    expect(container.querySelectorAll(".katex-display")).toHaveLength(1);
    expect(container.querySelector("p .katex")).not.toBeNull();
    expect(container.querySelector("p .katex-display")).toBeNull();
    expect(container.querySelector(".katex-display")?.closest("[dir=ltr]")).not.toBeNull();
  });

  it("renders a broken formula as visible red text instead of failing the reply", async () => {
    const { container } = render(
      <MarkdownRenderer enableMath content={"坏公式 $\\left( x + 1$ 之后继续"} variant="prose" />,
    );
    await waitFor(() => expect(container.querySelector(".katex-error, .katex")).not.toBeNull());
    expect(container).toHaveTextContent("之后继续");
  });
});
