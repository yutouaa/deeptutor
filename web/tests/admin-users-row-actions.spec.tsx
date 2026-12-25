import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { KeyRound, Trash2, UserCheck, CreditCard } from "lucide-react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { RowActions, type RowActionSpec } from "@/features/admin-users/RowActions";

// 手机和平板上，一行的操作收在「⋯」里。用鼠标的电脑上那排图标由用户页的几个用例点。

const router = vi.hoisted(() => ({ push: vi.fn(), prefetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) => key.replace(/\{\{(\w+)\}\}/g, (_all, name) => options?.[name] ?? ""),
  }),
}));

const calls = { reset: vi.fn(), remove: vi.fn() };

function actions(overrides: Partial<Record<"reset" | "remove", Partial<RowActionSpec>>> = {}): RowActionSpec[] {
  return [
    // 故意把「删除」放在前面：菜单里它总在分隔线下面。
    { text: "Delete", label: "Delete li", icon: Trash2, onSelect: calls.remove, danger: true, ...overrides.remove },
    { text: "Set up a plan", label: "Set up a plan", icon: CreditCard, href: "/admin/plans?user=u1" },
    { text: "Reset password", label: "Reset password for li", icon: KeyRound, onSelect: calls.reset, ...overrides.reset },
  ];
}

const trigger = () => screen.getByRole("button", { name: "More actions for li" });
const items = () => within(screen.getByRole("menu")).getAllByRole("menuitem");
const open = () => fireEvent.click(trigger());

/** 屏幕（390 宽）和按钮的位置；jsdom 自己量出来全是 0。 */
let screenHeight = 800;
let top = 100;
beforeEach(() => {
  screenHeight = 800;
  top = 100;
  vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(390);
  vi.spyOn(document.documentElement, "clientHeight", "get").mockImplementation(() => screenHeight);
  vi.spyOn(HTMLButtonElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(328, top, 44, 44));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  router.push.mockReset();
  calls.reset.mockReset();
  calls.remove.mockReset();
});

it("opens a named menu with the irreversible action last, below a divider", () => {
  render(<RowActions compact username="li" actions={actions()} />);
  expect(screen.queryByRole("menu")).toBeNull();
  open();

  expect(trigger()).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("menu", { name: "li" })).toBeInTheDocument();
  expect(items().map((item) => item.textContent)).toEqual(["Set up a plan", "Reset password", "Delete"]);
  expect(items()[0]).toHaveFocus();

  open();
  expect(screen.queryByRole("menu")).toBeNull();
});

it("runs the action once, closes, and leaves the focus on the row for the dialog to come back to", () => {
  let focused: Element | null = null;
  calls.reset.mockImplementation(() => {
    focused = document.activeElement;
  });
  render(<RowActions compact username="li" actions={actions()} />);
  open();
  fireEvent.click(screen.getByRole("menuitem", { name: "Reset password" }));

  expect(calls.reset).toHaveBeenCalledTimes(1);
  expect(focused).toBe(trigger());
  expect(screen.queryByRole("menu")).toBeNull();
});

it("goes to another page for an action that is a link", () => {
  render(<RowActions compact username="li" actions={actions()} />);
  open();
  fireEvent.click(screen.getByRole("menuitem", { name: "Set up a plan" }));
  expect(router.push).toHaveBeenCalledExactlyOnceWith("/admin/plans?user=u1");
});

it("closes on Escape, on a press outside, and on Tab, which moves on from the row", () => {
  render(<RowActions compact username="li" actions={actions()} />);
  open();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(trigger()).toHaveFocus();

  open();
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole("menu")).toBeNull();

  open();
  fireEvent.keyDown(items()[0]!, { key: "Tab" });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(trigger()).toHaveFocus();
});

it("opens where the whole menu fits: below, above, or moved up on a very low screen", () => {
  render(<RowActions compact username="li" actions={actions()} />);
  const placed = () => {
    open();
    const { top, bottom, right } = screen.getByRole("menu").style;
    open();
    return { top, bottom, right };
  };
  // 三项是 160 高。
  expect(placed()).toEqual({ top: "148px", bottom: "", right: "18px" });
  top = 740;
  expect(placed()).toEqual({ top: "", bottom: "64px", right: "18px" });
  screenHeight = 260;
  top = 110;
  expect(placed()).toEqual({ top: "88px", bottom: "", right: "18px" });
});

it("stays open and follows its row when the keyboard slides away or the list moves, until the row is gone", () => {
  screenHeight = 420;
  top = 300;
  render(<RowActions compact username="li" actions={actions()} />);
  open();
  expect(screen.getByRole("menu").style.bottom).toBe("124px");

  screenHeight = 800;
  fireEvent(window, new Event("resize"));
  expect(screen.getByRole("menu").style.top).toBe("348px");

  top = 200;
  fireEvent.scroll(document.body);
  expect(screen.getByRole("menu").style.top).toBe("248px");

  top = -80;
  fireEvent.scroll(document.body);
  expect(screen.queryByRole("menu")).toBeNull();
});

it("offers nothing that is not allowed", () => {
  render(<RowActions compact username="li" actions={actions({ remove: { disabled: true } })} />);
  open();
  expect(screen.getByRole("menuitem", { name: "Delete" })).toBeDisabled();
});

it("does not open while an action is running, and keeps the focus it was given", () => {
  const enable = { text: "Enable", label: "Enable li", icon: UserCheck, onSelect: vi.fn() };
  const { rerender } = render(<RowActions compact username="li" actions={[enable]} />);
  open();
  fireEvent.click(screen.getByRole("menuitem", { name: "Enable" }));
  rerender(<RowActions compact username="li" actions={[{ ...enable, busy: true }]} />);
  expect(trigger()).toHaveAttribute("aria-busy", "true");
  expect(trigger()).toHaveFocus();
  open();
  expect(screen.queryByRole("menu")).toBeNull();
});
