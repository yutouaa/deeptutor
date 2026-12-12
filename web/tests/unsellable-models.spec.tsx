import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UnsellableModels } from "@/features/plans/UnsellableModels";
import zh from "../locales/zh/app.json";

// 套餐页上「哪些模型卖不了、为什么」：原因是服务端计量器的英文原话，页面按原话查译文。

const mocks = vi.hoisted(() => ({ zh: false }));
const zhCatalog = zh as Record<string, string>;
const { t } = vi.hoisted(() => {
  const fill = (key: string, options?: Record<string, string | number>) =>
    options ? key.replace(/\{\{(\w+)\}\}/g, (_match, name) => String(options[name] ?? "")) : key;
  return { t: fill };
});
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string | number>) => t(mocks.zh ? (zhCatalog[key] ?? key) : key, options),
  }),
}));

const NO_WINDOW = "Declare this model's context window to sell it";
const model = (id: string, reason: string, extra: Record<string, string> = {}) => ({
  profile_id: "relay",
  model_id: id,
  model: `wire-${id}`,
  reason,
  ...extra,
});

afterEach(() => {
  cleanup();
  mocks.zh = false;
});

describe("the models that cannot be sold", () => {
  it("says nothing when every catalog model can be sold", () => {
    const { container } = render(<UnsellableModels models={[]} anySellable />);
    expect(container.textContent).toBe("");
  });

  it("points an admin with an empty catalog at the model settings", () => {
    render(<UnsellableModels models={[]} anySellable={false} />);
    expect(screen.getByText(/No model is set up in the model catalog yet\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open model settings" }).getAttribute("href")).toBe("/settings/llm");
  });

  it("keeps the list folded while some models can be sold, and names each model with its reason", () => {
    render(
      <UnsellableModels
        anySellable
        models={[
          model("flash", NO_WINDOW, { model_name: "Flash", profile_name: "Relay A" }),
          model("pro", "Thinking requires a separate reliable meter"),
        ]}
      />,
    );
    const details = screen.getByText("2 catalog models cannot be sold to students yet").closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain("Flash");
    expect(details.textContent).toContain("Relay A");
    expect(details.textContent).toContain(NO_WINDOW);
    // Without a display name the wire model is shown.
    expect(details.textContent).toContain("wire-pro");
    expect(screen.getByRole("link", { name: "Open model settings" })).toBeTruthy();
  });

  it("uses the singular for one model", () => {
    render(<UnsellableModels anySellable models={[model("flash", NO_WINDOW)]} />);
    expect(screen.getByText("1 catalog model cannot be sold to students yet")).toBeTruthy();
  });

  it("opens the list when no model can be sold at all", () => {
    render(<UnsellableModels anySellable={false} models={[model("flash", NO_WINDOW)]} />);
    const details = screen.getByText("None of the catalog models can be sold to students yet").closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(true);
  });

  it("does not leave a model without any explanation", () => {
    render(<UnsellableModels anySellable models={[model("flash", "")]} />);
    expect(screen.getByText("No reliable meter is available for this model.")).toBeTruthy();
  });

  it("shows the Chinese text for a reason it knows and the raw words for one it does not", () => {
    mocks.zh = true;
    render(
      <UnsellableModels
        anySellable
        models={[model("flash", NO_WINDOW), model("pro", "Some future refusal nobody translated")]}
      />,
    );
    expect(screen.getByText(zhCatalog[NO_WINDOW])).toBeTruthy();
    expect(screen.getByText("Some future refusal nobody translated")).toBeTruthy();
  });

  // 这几句来自 deeptutor/services/llm/metrics.py 里中转站计量器的拒绝；后端的测试用真实校验逻辑
  // 保证页面拿到的是其中之一，这里保证每一句都有中文。
  it.each([
    "A private subscription profile cannot be sold to students",
    "The relay meter needs an OpenAI-compatible chat API",
    "Declare this model's context window to sell it",
    "The endpoint is outside the fixed meter contract",
    "Thinking requires a separate reliable meter",
    "Set this DeepSeek model's reasoning effort to none to sell it",
    "Unknown header semantics are not metered",
    "The catalog model is unavailable",
  ])("has a Chinese text for the refusal “%s”", (reason) => {
    expect(zhCatalog[reason]).toBeTruthy();
    expect(zhCatalog[reason]).not.toBe(reason);
  });
});
