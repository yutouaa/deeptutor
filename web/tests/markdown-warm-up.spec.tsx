import { act } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

let idle: Array<() => void>;
let drawn: string[];

vi.mock("@/components/common/rich-markdown-loader", () => ({
  getRichMarkdownRenderer: () =>
    function Sample({ content }: { content: string }) {
      drawn.push(content);
      return <p>{content}</p>;
    },
}));

const stage = () => document.body.querySelector<HTMLElement>("body > div[inert]");
const runIdle = () => act(async () => idle.shift()?.());
/** 每个用例从「这次访问还没做过」开始。 */
const load = async () => {
  vi.resetModules();
  return (await import("@/components/common/markdown-warm-up")).warmUpMarkdown;
};

beforeEach(() => {
  idle = [];
  drawn = [];
  vi.stubGlobal("requestIdleCallback", (run: () => void) => idle.push(run));
  vi.stubGlobal("cancelIdleCallback", () => (idle = []));
});
afterEach(() => vi.unstubAllGlobals());

it("每次空闲只排一小段，读屏和点击都碰不到，排完就从页面里拿走，一次访问只做一遍", async () => {
  const warmUp = await load();
  warmUp();
  expect(stage()).toHaveAttribute("aria-hidden", "true");
  expect(stage()?.style).toMatchObject({ height: "0px", visibility: "hidden", position: "fixed" });

  for (let step = 1; step <= 5; step += 1) {
    await runIdle();
    expect(drawn).toHaveLength(step);
  }
  expect(drawn.join()).toContain("\\frac");
  await runIdle();
  expect(stage()).toBeNull();

  warmUp();
  expect(idle).toEqual([]);
  expect(stage()).toBeNull();
});

it("排到一半离开首页：停下来，不留东西在页面里", async () => {
  const cancel = (await load())();
  await runIdle();
  await act(async () => cancel());
  expect(stage()).toBeNull();
  expect(idle).toEqual([]);
});
