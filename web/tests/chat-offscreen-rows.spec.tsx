import { act, cleanup, render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AnswerRow } from "@/features/chat/messages/AnswerRow";
import { answersToDrawLater, useOffscreenRows } from "@/features/chat/messages/useOffscreenRows";
import { scrollToChatTurn } from "@/lib/chat-outline";
import { ROWS_SHIFTED, ROWS_UNSETTLED } from "@/lib/chat-row-shift";

// jsdom 不排版：每一行的真实高度由测试给出，带着限制时高度就是样式里写的那个值。
const VIEWPORT = 800;
let realHeight: number;
let idle: Array<() => void>;
let near: { callback: IntersectionObserverCallback; targets: Set<Element> } | null;
let supported: boolean;
let resized: Array<{ callback: ResizeObserverCallback; targets: Set<Element> }>;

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
  resized = [];
  vi.stubGlobal("CSS", { supports: () => supported });
  vi.stubGlobal("requestIdleCallback", (run: () => void) => idle.push(run));
  vi.stubGlobal("cancelIdleCallback", vi.fn());
  vi.stubGlobal(
    "ResizeObserver",
    class {
      targets = new Set<Element>();
      constructor(callback: ResizeObserverCallback) {
        resized.push({ callback, targets: this.targets });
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
  // 整段对话的高度就是各行加起来；跟着浏览器，滚动位置不会超过底部。
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return [...this.querySelectorAll("[data-chat-message-id]")].reduce(
      (sum, row) => sum + heightOf(row),
      0,
    );
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(VIEWPORT);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** `late`：前几条还没画，各占 600 像素。 */
function Conversation({
  ids,
  live = 1,
  late = 0,
  onDraw,
}: {
  ids: string[];
  live?: number;
  late?: number;
  onDraw?: (id: string) => void;
}) {
  const track = useOffscreenRows();
  return (
    <div data-testid="root" style={{ overflowY: "auto" }}>
      {ids.map((id, index) => (
        <AnswerRow
          key={index}
          track={index < ids.length - live ? track : undefined}
          lateHeight={index < late ? 600 : undefined}
          data-chat-message-id={id}
          data-testid={`row-${index}`}
        >
          <Answer id={id} onDraw={onDraw} />
        </AnswerRow>
      ))}
    </div>
  );
}

function Answer({ id, onDraw }: { id: string; onDraw?: (id: string) => void }) {
  useEffect(() => void onDraw?.(id), []); // eslint-disable-line react-hooks/exhaustive-deps
  return <p>{id}</p>;
}

const names = (count: number, prefix = "m") =>
  Array.from({ length: count }, (_, index) => `${prefix}${index}`);
const visibilityOf = (element: HTMLElement) =>
  element.style.getPropertyValue("content-visibility") || "normal";
const scroll = (root: HTMLElement) => act(() => void root.dispatchEvent(new Event("scroll")));
const step = () => act(() => idle.shift()!());
const drainIdle = () => {
  while (idle.length) step();
};
const rowsOf = (view: ReturnType<typeof render>) => [
  ...view.getByTestId("root").querySelectorAll<HTMLElement>("[data-chat-message-id]"),
];
const emptyRows = (view: ReturnType<typeof render>) =>
  rowsOf(view).flatMap((row, index) => (row.childElementCount ? [] : [index]));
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

/** 每一行里面的高度变了，浏览器在上屏之前告诉盯着它的那些。 */
function grow(height: number) {
  realHeight = height;
  act(() => {
    for (const { callback, targets } of resized)
      callback([...targets].map((target) => ({ target })) as never, {} as ResizeObserver);
  });
}

describe("useOffscreenRows", () => {
  it("打开旧对话时只画最后几条，前面的趁空闲从下往上画、量准，看着的内容不动", () => {
    const drawn: string[] = [];
    const view = render(
      <Conversation ids={names(10)} late={6} onDraw={(id) => drawn.push(id)} />,
    );
    const rows = rowsOf(view);
    expect(rows.map(visibilityOf)).toEqual([
      ...Array(6).fill("hidden"),
      ...Array(4).fill("normal"),
    ]);
    expect(emptyRows(view)).toEqual([0, 1, 2, 3, 4, 5]);

    const root = view.getByTestId("root");
    root.scrollTop = 6 * 600 + 4 * 900 - VIEWPORT; // 停在最底下
    const watched = rows[9].getBoundingClientRect().top;
    drawn.length = 0;
    while (idle.length) {
      step();
      expect(rows[9].getBoundingClientRect().top).toBe(watched);
    }
    expect(drawn).toEqual(["m5", "m4", "m3", "m2", "m1", "m0"]);
    expect(rows.slice(0, 6).map(visibilityOf)).toEqual(Array(6).fill("auto"));
    expect(rows.slice(0, 6).map(heightOf)).toEqual(Array(6).fill(realHeight));
    expect(root.hasAttribute(ROWS_UNSETTLED)).toBe(false);
  });

  it("字数估高了，最后几条不够一屏：上屏之前接着往上画满", () => {
    realHeight = 150;
    const view = render(<Conversation ids={names(10)} late={8} />);
    // 两条 150 像素不够 800 像素的一屏，要六条。
    expect(emptyRows(view)).toEqual([0, 1, 2, 3]);
    expect(rowsOf(view).map(visibilityOf)).toEqual([
      ...Array(4).fill("hidden"),
      ...Array(6).fill("normal"),
    ]);
  });

  it("跳到还没画的地方：露出来的当场画，接着从近到远画", () => {
    const drawn: string[] = [];
    const view = render(
      <Conversation ids={names(10)} late={6} onDraw={(id) => drawn.push(id)} />,
    );
    const root = view.getByTestId("root");
    root.scrollTop = 0; // 跳到了最上面
    drawn.length = 0;
    scroll(root);
    expect(drawn).toEqual(["m0"]);
    expect(visibilityOf(view.getByTestId("row-0"))).toBe("normal");
    report(view.getByTestId("row-1"), true); // 在屏幕下面，离得不到一屏
    expect(drawn).toEqual(["m0"]);
    step();
    expect(drawn).toEqual(["m0", "m1"]);
    expect(visibilityOf(view.getByTestId("row-1"))).toBe("normal");
  });

  it("往上甩：早就报过「快到了」、现在才滚进屏幕的行也当场画，不等浏览器空闲", () => {
    const view = render(<Conversation ids={names(10)} late={6} />);
    const root = view.getByTestId("root");
    root.scrollTop = 3700;
    report(view.getByTestId("row-5"), true);
    expect(emptyRows(view)).toContain(5); // 还在屏幕上面一点
    root.scrollTop = 3400;
    scroll(root);
    expect(emptyRows(view)).toEqual([0, 1, 2, 3, 4]);
    expect(visibilityOf(view.getByTestId("row-5"))).toBe("normal");
  });

  it("画好了、还藏着等量高度的行一滚进屏幕就放开，不等观察器来报", () => {
    const view = render(<Conversation ids={names(10)} late={6} />);
    const root = view.getByTestId("root");
    root.scrollTop = 3600;
    step(); // 画出第 5 条，还没量
    expect(emptyRows(view)).toEqual([0, 1, 2, 3, 4]);
    expect(visibilityOf(view.getByTestId("row-5"))).toBe("hidden");
    root.scrollTop = 3400;
    scroll(root);
    expect(visibilityOf(view.getByTestId("row-5"))).toBe("normal");
    expect(root.scrollTop).toBe(3400 + realHeight - 600);
  });

  it("画出来的比估计的矮很多，上面的跟着露出来：也当场画，一条都不空着", () => {
    realHeight = 100;
    const view = render(<Conversation ids={names(20)} late={10} />);
    const root = view.getByTestId("root");
    root.scrollTop = 5000; // 第 8 条的中间
    scroll(root);
    const shown = rowsOf(view).filter((row) => {
      const { top, bottom } = row.getBoundingClientRect();
      return bottom > 0 && top < VIEWPORT;
    });
    expect(shown.length).toBeGreaterThan(5);
    expect(shown.every((row) => row.childElementCount && visibilityOf(row) === "normal")).toBe(true);
  });

  it("刚画出来的回答又长高一截（卡片、排版代码晚到）：下面正在看的不动；过一会儿就不管了", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const view = render(<Conversation ids={names(10)} late={6} />);
      const root = view.getByTestId("root");
      root.scrollTop = 3400;
      scroll(root); // 第 5 条横在屏幕上沿，当场画
      const row = view.getByTestId("row-5");
      const below = row.getBoundingClientRect().bottom;
      const { scrollTop } = root;
      resized = resized.filter(({ targets }) => targets.has(row));
      grow(1100);
      expect(row.getBoundingClientRect().bottom).toBe(below);
      expect(root.scrollTop).toBe(scrollTop + 200);

      act(() => void vi.advanceTimersByTime(2000));
      grow(1300); // 学生自己展开了什么
      expect(root.scrollTop).toBe(scrollTop + 200);
    } finally {
      vi.useRealTimers();
    }
  });

  it("人还在滚的时候只画不量，停下来再量，不打断惯性", () => {
    vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
    try {
      const view = render(<Conversation ids={names(10)} late={6} />);
      const root = view.getByTestId("root");
      const shifted = vi.fn();
      root.addEventListener(ROWS_SHIFTED, shifted);
      root.scrollTop = 3700;
      act(() => void root.dispatchEvent(new Event("touchmove")));
      // 甩着滚的时候浏览器不给空闲：一次空闲回调都不跑，两屏以内的也要画得出来。
      for (let frame = 0; frame < 30; frame += 1) {
        act(() => void vi.advanceTimersByTime(16));
        scroll(root);
      }
      expect(emptyRows(view)).toEqual([0, 1, 2]);
      expect(shifted).not.toHaveBeenCalled();
      act(() => void vi.advanceTimersByTime(500));
      drainIdle();
      expect(emptyRows(view)).toEqual([]);
      expect(shifted).toHaveBeenCalled();
      expect(root.hasAttribute(ROWS_UNSETTLED)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("还没画的那条成了最后一条（后面的被删掉）：马上画出来", () => {
    const view = render(<Conversation ids={names(10)} late={6} />);
    view.rerender(<Conversation ids={names(4)} late={6} />);
    expect(view.getByTestId("row-3").childElementCount).toBe(1);
    expect(visibilityOf(view.getByTestId("row-3"))).toBe("normal");
  });

  it("看到一半才来的行不空着", () => {
    const view = render(<Conversation ids={names(4)} />);
    view.rerender(<Conversation ids={names(10)} late={9} />);
    expect(emptyRows(view)).toEqual([]);
  });

  it("回答比估计的矮：浏览器已经往回收过滚动位置，不再减第二遍", () => {
    realHeight = 250;
    const view = render(<Conversation ids={names(10)} late={6} />);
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
    const view = render(<Conversation ids={names(10)} late={6} />);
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
    const view = render(<Conversation ids={names(10)} late={6} />);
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
    const view = render(<Conversation ids={names(10)} late={6} />);
    const root = view.getByTestId("root");
    root.scrollTop = 3700;
    report(view.getByTestId("row-5"), true);
    step();
    expect(visibilityOf(view.getByTestId("row-5"))).toBe("normal");
    expect(root.scrollTop).toBe(4000);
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
    expect(answersToDrawLater(Array(10).fill("一段回答".repeat(200))).size).toBe(0);
  });

  it("离开页面时不留下观察器", () => {
    const view = render(<Conversation ids={names(4)} />);
    const { targets } = near!;
    expect(targets.size).toBe(3);
    view.unmount();
    expect(targets.size).toBe(0);
  });
});

describe("answersToDrawLater", () => {
  const long = "先把已知条件写出来，再看要求的是什么。".repeat(40);

  it("最后一问一答总是直接画，往上够一屏了，更早的才留到后面", () => {
    const later = answersToDrawLater(["问", long, "问", long, "问", long]);
    expect([...later.keys()].sort()).toEqual([0, 1, 2]);
    expect(later.get(1)).toBeGreaterThan(300);
  });

  it("都很短、一屏装得下时全部直接画", () => {
    expect(answersToDrawLater(Array(8).fill("好的。")).size).toBe(0);
    expect(answersToDrawLater(["问", long]).size).toBe(0);
  });
});
