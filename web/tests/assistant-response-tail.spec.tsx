import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import AssistantResponse from "@/components/common/AssistantResponse";
import { initI18n } from "@/i18n/init";

initI18n("en");

vi.mock("@/components/common/MarkdownRenderer", () => ({
  default: ({ content }: { content: string }) => <p data-testid="answer">{content}</p>,
}));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("holds a half-written formula, but not once the writing has paused", () => {
  const { container, rerender } = render(<AssistantResponse content="" isStreaming />);
  const shown = () => container.textContent;
  const write = (content: string, isStreaming = true) => {
    rerender(<AssistantResponse content={content} isStreaming={isStreaming} />);
    act(() => vi.advanceTimersByTime(700));
  };

  write("一共 $30 \\times");
  expect(shown()).toBe("一共 ");

  // The turn is still open, but no word has come for a while.
  act(() => vi.advanceTimersByTime(1500));
  expect(shown()).toBe("一共 $30 \\times");

  // What has been shown is not taken back when the writing goes on.
  write("一共 $30 \\times \\frac{3}");
  expect(shown()).toBe("一共 $30 \\times");
  write("一共 $30 \\times \\frac{3}{5}$ 升");
  expect(shown()).toBe("一共 $30 \\times \\frac{3}{5}$ 升");

  write("一共 $30 \\times \\frac{3}{5}$ 升，**答", false);
  expect(shown()).toBe("一共 $30 \\times \\frac{3}{5}$ 升，**答");
});
