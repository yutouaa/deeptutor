import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { StrictMode, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { useConfirm } from "@/components/ui/useConfirm";

afterEach(cleanup);

function Page() {
  const [confirm, dialog] = useConfirm();
  const [gone, setGone] = useState(false);
  return (
    <>
      <a href="#top">第一个链接</a>
      {gone ? null : (
        <button
          type="button"
          onClick={async () => {
            if (await confirm({ title: "删掉吗？", body: "删了找不回来。", confirmLabel: "删掉", tone: "danger" })) setGone(true);
          }}
        >
          删除
        </button>
      )}
      {dialog}
    </>
  );
}

const ask = () => {
  render(<Page />);
  const opener = screen.getByRole("button", { name: "删除" });
  opener.focus();
  fireEvent.click(opener);
  return opener;
};
const settle = (run: () => void) => act(async () => run());

describe("确认框", () => {
  it("取消以后焦点回到刚才按的按钮，不会掉到页面最上面", async () => {
    const opener = ask();
    const cancel = screen.getByRole("button", { name: /^(Cancel|取消)$/ });
    expect(document.activeElement).toBe(cancel);
    await settle(() => fireEvent.click(cancel));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("按 Esc 也一样；按钮已经不在了就不去找它", async () => {
    const opener = ask();
    await settle(() => fireEvent.keyDown(window, { key: "Escape" }));
    expect(document.activeElement).toBe(opener);
    fireEvent.click(opener);
    await settle(() => fireEvent.click(screen.getByRole("button", { name: "删掉" })));
    expect(screen.queryByRole("button", { name: "删除" })).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("开发模式里 React 把每个 effect 跑两遍，焦点也还在「取消」上", () => {
    render(<Page />, { wrapper: StrictMode });
    const opener = screen.getByRole("button", { name: "删除" });
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^(Cancel|取消)$/ }));
  });

  it("回答以后焦点已经到了别处（比如又开了一个框），就不去抢", async () => {
    ask();
    const link = screen.getByRole("link", { name: "第一个链接" });
    await settle(() => {
      fireEvent.click(screen.getByRole("button", { name: /^(Cancel|取消)$/ }));
      link.focus();
    });
    expect(document.activeElement).toBe(link);
  });

  it("Tab 只在框里转，不会走到后面的页面", () => {
    ask();
    const [first, , last] = screen.getAllByRole("button").filter((button) => button.closest("[role=alertdialog]"));
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("盖在共用的弹窗上面", () => {
    ask();
    const layer = (text: string) => Number(/z-\[(\d+)\]/.exec(text)?.[1]);
    expect(layer(screen.getByRole("alertdialog").className)).toBeGreaterThan(layer(readFileSync("shared/ui/Dialog.tsx", "utf8")));
  });
});

describe("红字", () => {
  const css = readFileSync("app/globals.css", "utf8");
  const light = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const over = (top: string, under: string) =>
    `#${[1, 3, 5].map((at) => Math.round(parseInt(top.slice(at, at + 2), 16) * 0.1 + parseInt(under.slice(at, at + 2), 16) * 0.9).toString(16).padStart(2, "0")).join("")}`;

  it.each([":root", ".dark", ".theme-snow"])("%s 里写在提示框的浅红底上也读得清（对比度不低于 4.5）", (theme) => {
    const block = css.slice(css.indexOf(`  ${theme} {`)).split("}")[0];
    const color = (name: string) => new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(block)?.[1] ?? "";
    const [text, under] = [light(color("destructive-text")), light(over(color("destructive"), color("card")))];
    expect((Math.max(text, under) + 0.05) / (Math.min(text, under) + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});
