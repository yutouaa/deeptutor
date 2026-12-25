import { createElement } from "react";
import { createRoot } from "react-dom/client";

import { whenIdle } from "@/lib/when-idle";

import { getRichMarkdownRenderer } from "./rich-markdown-loader";

/**
 * 第一次排一条带公式的回答，慢手机要卡住一两百毫秒：解析和排公式的代码都是头一回跑，公式字体
 * 也还没下载，到了又要整个重排一遍。首页空着没事时先在看不见的地方排一小段，学生打开旧对话、或者
 * 第一个回答出来时就不用等这些了。每次只排一小句，排完等下一个空闲再接着。
 */
const SAMPLES = [
  "先看**已知**，再看要求什么。",
  "### 解\n\n1. 移项\n2. 化简\n\n- `x` 是未知数",
  "由 $x^2 = 4$ 得 $x = \\pm 2$。",
  "$$\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$",
  "| 次数 | 结果 |\n| --- | --- |\n| 1 | $a_1$ |",
];
/** 差不多每条带公式的回答都用到这两个，其余的用到再取。 */
const FONTS = ["1em KaTeX_Main", "italic 1em KaTeX_Math"];

let warmed = false;

/** 解析器和公式的代码都到了之后再叫，一次访问只做一遍。返回取消的办法。 */
export function warmUpMarkdown(): () => void {
  const renderer = getRichMarkdownRenderer();
  if (!renderer || warmed) return () => undefined;
  warmed = true;
  for (const font of FONTS) void document.fonts?.load(font).catch(() => undefined);
  // 放进页面里才会真的去算样式、排字；占不到地方，也看不见、点不着、读不出来。
  const stage = document.createElement("div");
  stage.setAttribute("inert", "");
  stage.setAttribute("aria-hidden", "true");
  stage.style.cssText =
    "position:fixed;top:0;left:0;width:20rem;height:0;overflow:hidden;visibility:hidden";
  document.body.append(stage);
  const root = createRoot(stage);
  const leave = () => {
    root.render(null);
    stage.remove();
  };
  const samples = SAMPLES.values();
  const next = () => {
    const { value: content, done } = samples.next();
    if (done) return leave();
    root.render(createElement(renderer, { content, enableMath: true }));
    cancelIdle = whenIdle(next);
  };
  let cancelIdle = whenIdle(next);
  return () => {
    cancelIdle();
    leave();
  };
}
