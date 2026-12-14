"use client";

import katex from "katex";
import { memo } from "react";

/**
 * 回答里的公式：每个只排版一次，之后原样复用。
 *
 * 流式输出时整篇 Markdown 每次都重新解析、重新渲染。公式走 rehype-katex 时，每一次
 * 都把回答里「所有」公式重新排一遍版、再转成 hast、再交给 React 比对，公式一多，一次
 * 更新就几十毫秒（手机上翻几倍）。这里换成：rehypeMathNode 把公式节点换成一个自定义
 * 元素，只带 TeX 源码；MathNode 是 memo 组件，TeX 不变就整棵子树都不动，KaTeX 的 HTML
 * 也按源码缓存。已经写完的公式因此不再有任何开销，每次更新只处理新出现的那一小段。
 *
 * 排版结果与 rehype-katex 相同：同一个 katex.renderToString，先严格、失败再宽松，
 * 都不行就退回带红色的原文。
 */

export const MATH_TAG = "dt-math";

const MATH_CLASSES = new Set(["language-math", "math-display", "math-inline"]);
const CACHE_LIMIT = 600;
const CACHE_EVICT = 150;

const htmlCache = new Map<string, string>();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function typeset(tex: string, display: boolean): string {
  try {
    return katex.renderToString(tex, { displayMode: display, throwOnError: true });
  } catch (error) {
    try {
      return katex.renderToString(tex, {
        displayMode: display,
        strict: "ignore",
        throwOnError: false,
      });
    } catch {
      return (
        `<span class="katex-error" style="color:#cc0000" title="${escapeHtml(String(error))}">` +
        `${escapeHtml(tex)}</span>`
      );
    }
  }
}

/** 排好版的 HTML；同一个公式只排一次。 */
export function renderMathHtml(tex: string, display: boolean): string {
  const key = `${display ? "D" : "I"}${tex}`;
  const hit = htmlCache.get(key);
  if (hit !== undefined) return hit;
  const html = typeset(tex, display);
  if (htmlCache.size >= CACHE_LIMIT) {
    // Map 按插入顺序遍历，先删最早的一批。
    let drop = CACHE_EVICT;
    for (const oldest of htmlCache.keys()) {
      htmlCache.delete(oldest);
      if (--drop <= 0) break;
    }
  }
  htmlCache.set(key, html);
  return html;
}

type HastNode = {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  value?: string;
};

function classNamesOf(node: HastNode): string[] {
  const value = node.properties?.className;
  return Array.isArray(value) ? value.map(String) : [];
}

function textOf(node: HastNode): string {
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(textOf).join("");
}

/**
 * 把 remark-math 产出的公式节点换成 <dt-math data-tex data-display>。
 * 识别规则与 rehype-katex 一致：`pre > code.language-math` 是块公式，
 * 带 language-math / math-display / math-inline 类的元素是行内或块公式。
 */
export function rehypeMathNode() {
  function walk(parent: HastNode): void {
    const children = parent.children;
    if (!children) return;
    for (let index = 0; index < children.length; index += 1) {
      const node = children[index];
      if (node.type !== "element") continue;
      let tex: string | null = null;
      let display = false;
      const only = node.children?.length === 1 ? node.children[0] : null;
      if (
        node.tagName === "pre" &&
        only?.type === "element" &&
        only.tagName === "code" &&
        classNamesOf(only).includes("language-math")
      ) {
        tex = textOf(node);
        display = true;
      } else {
        const classes = classNamesOf(node);
        if (classes.some((name) => MATH_CLASSES.has(name))) {
          tex = textOf(node);
          display = classes.includes("math-display");
        }
      }
      if (tex === null) {
        walk(node);
        continue;
      }
      children[index] = {
        type: "element",
        tagName: MATH_TAG,
        properties: { dataTex: tex, dataDisplay: display ? "true" : "false" },
        children: [],
      };
    }
  }
  return (tree: HastNode) => walk(tree);
}

type MathNodeProps = {
  "data-tex"?: string;
  "data-display"?: string;
};

function MathNodeView(props: MathNodeProps) {
  const tex = props["data-tex"] ?? "";
  const display = props["data-display"] === "true";
  const html = renderMathHtml(tex, display);
  return display ? (
    <div dir="ltr" dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <span dir="ltr" dangerouslySetInnerHTML={{ __html: html }} />
  );
}

/**
 * react-markdown 每次解析都会给组件一个全新的 `node` 对象，所以不能用默认的浅比较，
 * 只看 TeX 源码和显示模式。
 */
export const MathNode = memo(
  MathNodeView,
  (previous, next) =>
    previous["data-tex"] === next["data-tex"] &&
    previous["data-display"] === next["data-display"],
);
