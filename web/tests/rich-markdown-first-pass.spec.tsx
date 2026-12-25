import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { initI18n } from "@/i18n/init";

initI18n("en");

const passes = vi.hoisted(() => ({ count: 0 }));
vi.mock("react-markdown", async (importOriginal) => {
  const { default: Markdown } = await importOriginal<typeof import("react-markdown")>();
  return {
    default: (props: Parameters<typeof Markdown>[0]) => {
      passes.count += 1;
      return Markdown(props);
    },
  };
});

import RichMarkdownRenderer from "@/components/common/RichMarkdownRenderer";
import { preloadMarkdownMath } from "@/components/common/markdown-math-loader";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 20));
const TABLE = "| 步骤 | 说明 |\n| --- | --- |\n| 1 | 先移项<br>再化简 $x^2$ |";

it("排版用的代码到齐之后，后面的回答一遍就排好：不先露出 <br>，也不排第二遍", async () => {
  await preloadMarkdownMath();
  const first = render(<RichMarkdownRenderer content={TABLE} enableMath allowHtml />);
  await act(async () => void (await import("rehype-raw")));
  await act(settle);
  expect(first.container.querySelector("td br")).not.toBeNull();

  passes.count = 0;
  const next = render(<RichMarkdownRenderer content={TABLE} enableMath allowHtml />);
  expect(next.container.querySelector("td br")).not.toBeNull();
  expect(next.container.querySelector(".katex")).not.toBeNull();
  await act(settle);
  expect(passes.count).toBe(1);
});

it("不排公式的地方，公式代码到了也还是原样的文字", async () => {
  await preloadMarkdownMath();
  const { container } = render(<RichMarkdownRenderer content="由 $x^2$ 得" />);
  expect(container).toHaveTextContent("由 $x^2$ 得");
  await act(async () => undefined);
  expect(container).toHaveTextContent("由 $x^2$ 得");
});
