import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useOffscreenRows } from "@/features/chat/messages/useOffscreenRows";
import { scrollToChatTurn } from "@/lib/chat-outline";
import { ROWS_SHIFTED, ROWS_UNSETTLED } from "@/lib/chat-row-shift";

// jsdom 不排版：每一行的真实高度由测试给出，带着限制时高度就是样式里写的那个值。
const VIEWPORT = 800;
let realHeight: number;
let idle: Array<() => void>;
let near: { callback: IntersectionObserverCallback; targets: Set<Element> } | null;
let supported: boolean;

function heightOf(element: Element): number {
  const style = (element as HTMLElement).style;
  const visibility = style.getPropertyValue("content-visibility");
  if (visibility === "auto" || visibility === "hidden")
    return Number.parseFloat(style.getPropertyValue("contain-intrinsic-block-size"));
  return realHeight;
}

beforeEach(() => {
  realHeight = 900;
  idle = [];
  near = null;
  supported = true;
  vi.stubGlobal("CSS", { supports: () => supported });
  vi.stubGlobal("requestIdleCallback", (run: () => void) => idle.push(run));
  vi.stubGlobal("cancelIdleCallback", vi.fn());
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      targets = new Set<Element>();
      constructor(callback: IntersectionObserverCallback) {
        near = { callback, targets: this.targets };
      }
      observe(element: Element) {
        this.targets.add(element);
      }
      unobserve(element: Element) {
        this.targets.delete(element);
      }
      disconnect() {
        this.targets.clear();
      }
    },
  );
  // 整段对话往上滚了 scrollTop；行一条接一条往下排。
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.dataset.testid === "root") {
      return { top: 0, bottom: VIEWPORT, height: VIEWPORT } as DOMRect;
    }
    const root = this.closest<HTMLElement>("[data-testid=root]")!;
    const rows = [...root.querySelectorAll("[data-chat-message-id]")];
    const top =
      rows.slice(0, rows.indexOf(this)).reduce((sum, row) => sum + heightOf(row), 0) -
      root.scrollTop;
    const height = heightOf(this);
    return { top, height, bottom: top + height } as DOMRect;
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Conversation({ ids, live = 1 }: { ids: string[]; live?: number }) {
  const rowRef = useOffscreenRows();
  return (
    <div data-testid="root" style={{ overflowY: "auto" }}>
      {ids.map((id, index) => (
        <div
          key={index}
          ref={index < ids.length - live ? rowRef : undefined}
          data-chat-message-id={id}
          data-testid={`row-${index}`}
        />
      ))}
    </div>
  );
}

const names = (count: number, prefix = "m") =>
  Array.from({ length: count }, (_, index) => `${prefix}${index}`);
const visibilityOf = (element: HTMLElement) =>
  element.style.getPropertyValue("content-visibility") || "normal";
const drainIdle = () => {
  while (idle.length) idle.shift()!();
};
function report(element: HTMLElement, isIntersecting: boolean) {
  act(() =>
    near!.callback(
      [
        { target: element, isIntersecting, boundingClientRect: element.getBoundingClientRect() },
      ] as unknown as IntersectionObserverEntry[],
      {} as IntersectionObserver,
    ),
  );
}

describe("useOffscreenRows", () => {
  it("打开旧对话时前面的回答先占位，趁空闲量准，看着的内容不动", () => {
    const view = render(<Conversation ids={names(10)} />);
    const rows = Array.from({ length: 10 }, (_, index) => view.getByTestId(`row-${index}`));
    // 9 条可以离屏：最后 3 条直接排好，前 6 条占位。
    expect(rows.map(visibilityOf)).toEqual([
      ...Array(6).fill("hidden"),
      ...Array(4).fill("normal"),
    ]);

    const root = view.getByTestId("root");
    root.scrollTop = 6 * 600 + 3 * 900; // 停在最底下
    const watched = rows[9].getBoundingClientRect().top;
    drainIdle();
    expect(rows.slice(0, 6).map(visibilityOf)).toEqual(Array(6).fill("auto"));
    expect(rows.slice(0, 6).map(heightOf)).toEqual(Array(6).fill(realHeight));
    expect(rows[9].getBoundingClientRect().top).toBe(watched);
  });

  it("回答比估计的矮：浏览器已经往回收过滚动位置，不再减第二遍", () => {
    realHeight = 250;
    const view = render(<Conversation ids={names(10)} />);
    const root = view.getByTestId("root");
    const rows = [...root.querySelectorAll<HTMLElement>("[data-chat-message-id]")];
    // 真浏览器里，内容变矮时滚动位置会被收到新的最大值；jsdom 不会，这里补上。
    const bottom = () => rows.reduce((sum, row) => sum + heightOf(row), 0) - VIEWPORT;
    let position = bottom();
    Object.defineProperty(root, "scrollTop", {
      get: () => (position = Math.min(position, bottom())),
      set: (value: number) => (position = Math.min(value, bottom())),
    });
    const shifts: number[] = [];
    root.addEventListener(ROWS_SHIFTED, (event) => shifts.push((event as CustomEvent).detail));
    drainIdle();
    expect(rows.slice(0, 6).map(heightOf)).toEqual(Array(6).fill(250));
    expect(root.scrollTop).toBe(bottom());
    expect(shifts).toEqual(Array(6).fill(-350));
  });

  it("只差不到一个像素时不写滚动位置，免得打断平滑滚动", () => {
    const view = render(<Conversation ids={names(4)} />);
    const row = view.getByTestId("row-0");
    report(row, false);
    const root = view.getByTestId("root");
    root.scrollTop = 2000;
    const shifted = vi.fn();
    root.addEventListener(ROWS_SHIFTED, shifted);
    realHeight = 900.4;
    report(row, true);
    expect(visibilityOf(row)).toBe("normal");
    expect(root.scrollTop).toBe(2000);
    expect(shifted).not.toHaveBeenCalled();
  });

  it("还没量完时跳到旧问题：直接跳过去；量完之后才平滑滚动", () => {
    const view = render(<Conversation ids={names(10)} />);
    const root = view.getByTestId("root");
    const scrollTo = vi.fn();
    root.scrollTo = scrollTo as typeof root.scrollTo;
    view.getByTestId("row-1").dataset.turnKey = "asked";
    expect(root.hasAttribute(ROWS_UNSETTLED)).toBe(true);
    scrollToChatTurn(root, "asked");
    expect(scrollTo.mock.lastCall![0].behavior).toBe("auto");
    drainIdle();
    expect(root.hasAttribute(ROWS_UNSETTLED)).toBe(false);
    scrollToChatTurn(root, "asked");
    expect(scrollTo.mock.lastCall![0].behavior).toBe("smooth");
  });

  it("跳过去之后横在屏幕上沿、还空白的那条变高：下面正在看的不动", () => {
    const view = render(<Conversation ids={names(10)} />);
    const root = view.getByTestId("root");
    root.scrollTop = 3 * 600 - 56; // row-3 的上沿停在 56 像素处，row-2 横在屏幕上沿
    report(view.getByTestId("row-2"), true);
    expect(view.getByTestId("row-3").getBoundingClientRect().top).toBe(56);
  });

  it("离开屏幕附近的行带着准确高度省掉，回来之前先恢复", () => {
    const view = render(<Conversation ids={names(4)} />);
    const row = view.getByTestId("row-0");
    expect(visibilityOf(row)).toBe("normal");
    report(row, false);
    expect(visibilityOf(row)).toBe("auto");
    expect(row.style.getPropertyValue("contain-intrinsic-block-size")).toBe("900px");
    report(row, true);
    expect(visibilityOf(row)).toBe("normal");
    expect(row.style.getPropertyValue("contain-intrinsic-block-size")).toBe("");
  });

  it("还没量过的行先滚到了附近：变高多少，滚动位置补多少", () => {
    const view = render(<Conversation ids={names(10)} />);
    const root = view.getByTestId("root");
    root.scrollTop = 3000;
    report(view.getByTestId("row-2"), true);
    expect(visibilityOf(view.getByTestId("row-2"))).toBe("normal");
    expect(root.scrollTop).toBe(3300);
  });

  it("发消息时已经省掉的行不放开，整段对话不会重算一遍", () => {
    const view = render(<Conversation ids={names(4)} />);
    const row = view.getByTestId("row-0");
    report(row, false);
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver((records) => changes.push(...records));
    observer.observe(row, { attributes: true });
    view.rerender(<Conversation ids={[...names(4), "m4", "m5"]} />);
    changes.push(...observer.takeRecords());
    observer.disconnect();
    expect(changes).toEqual([]);
    expect(visibilityOf(row)).toBe("auto");
  });

  it("同一个节点换成另一条消息（换分支）时重新量高度", () => {
    const view = render(<Conversation ids={names(4)} />);
    const row = view.getByTestId("row-0");
    report(row, false);
    row.style.setProperty("contain-intrinsic-block-size", "123px");
    view.rerender(<Conversation ids={names(4, "other")} />);
    drainIdle();
    expect(heightOf(row)).toBe(realHeight);
    expect(visibilityOf(row)).toBe("auto");
  });

  it("浏览器不支持时什么也不做", () => {
    supported = false;
    const view = render(<Conversation ids={names(10)} />);
    expect(near).toBeNull();
    expect(visibilityOf(view.getByTestId("row-0"))).toBe("normal");
  });

  it("离开页面时不留下观察器", () => {
    const view = render(<Conversation ids={names(4)} />);
    const { targets } = near!;
    expect(targets.size).toBe(3);
    view.unmount();
    expect(targets.size).toBe(0);
  });
});
