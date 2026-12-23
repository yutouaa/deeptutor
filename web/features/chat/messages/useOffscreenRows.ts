"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

import { ROWS_SHIFTED, ROWS_UNSETTLED } from "@/lib/chat-row-shift";

/**
 * 长对话里离屏幕远的回答，让浏览器先不去算它的样式、排版和绘制。
 *
 * 一段讲解里十几个公式就有上千个节点，二十几轮下来两万多个。回答一片一片出来时，每一片
 * 都要量一次整段对话的高度，浏览器就把这两万多个节点重算一遍：慢手机上一次能卡一秒多。
 * 这里给远处的回答加上 `content-visibility: auto`，并写死它量过的高度，所以滚动条长度、
 * 跳转位置都和原来一样；滚到附近时提前取消，屏幕上的内容从来不带这个限制（它会裁掉
 * 伸出去的菜单和提示）。节点仍然在页面里，查找、复制、读屏照旧。
 *
 * 一次来很多条（打开旧对话）时，前面那些先用估计的高度占位，首屏不用等它们；随后趁空闲
 * 从下往上一条条量准，量的时候补上滚动位置，看着的内容不会动。
 *
 * 浏览器不支持时什么也不做。
 */

/** 一次来这么多条，才算「打开旧对话」。 */
const BULK_ROWS = 6;
/** 打开旧对话时，最后这几条回答直接排好，不占位：往上翻一两屏不会碰到还没量的。 */
const READY_ROWS = 3;
const ESTIMATED_HEIGHT = 600;
/** 每次空闲最多量这么久，至少量一条。 */
const MEASURE_BUDGET_MS = 8;
/** 上下各留一屏，滚到之前就恢复正常。 */
const NEAR_MARGIN = "100% 0px";

interface Row {
  /** 现在写在样式里的高度；没有限制时为 null。 */
  height: number | null;
  /** 高度是估计的，或者因为字体、宽度、内容变了不再可信。 */
  stale: boolean;
  /** 这一行现在装的是哪条消息。 */
  message: string | undefined;
}

function supported(): boolean {
  return (
    typeof IntersectionObserver !== "undefined" &&
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    CSS.supports("content-visibility", "auto") &&
    CSS.supports("contain-intrinsic-block-size", "1px")
  );
}

function scrollRootOf(element: Element): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

/**
 * `auto` 时浏览器快滚到了会自己先排出来，高度已经量准，不会挪动别的内容。还没量过的用
 * `hidden`：浏览器不会抢在我们前面排它，变高了多少才补得上。
 */
function contain(element: HTMLElement, row: Row, height: number, estimated = false) {
  row.height = height;
  row.stale = estimated;
  element.style.setProperty("contain-intrinsic-block-size", `${height}px`);
  element.style.setProperty("content-visibility", estimated ? "hidden" : "auto");
}

function release(element: HTMLElement, row: Row) {
  if (row.height === null) return;
  row.height = null;
  row.stale = false;
  element.style.removeProperty("content-visibility");
  element.style.removeProperty("contain-intrinsic-block-size");
}

const whenIdle = (run: () => void): (() => void) => {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(run, { timeout: 500 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(run, 30);
  return () => clearTimeout(id);
};

const messageOf = (element: HTMLElement) => element.dataset.chatMessageId;

/** 管一个滚动区里的若干行。和 React 无关，样式只由这里写。 */
class OffscreenRows {
  private rows = new Map<HTMLElement, Row>();
  private arrivals: HTMLElement[] = [];
  private root: HTMLElement | null = null;
  private near: IntersectionObserver | null = null;
  private width: ResizeObserver | null = null;
  private lastWidth = 0;
  private cancelIdle: (() => void) | null = null;

  add(element: HTMLElement) {
    this.rows.set(element, { height: null, stale: false, message: messageOf(element) });
    this.arrivals.push(element);
    this.near?.observe(element);
  }

  remove(element: HTMLElement) {
    const row = this.rows.get(element);
    if (row) release(element, row);
    this.rows.delete(element);
    this.near?.unobserve(element);
  }

  /** 每次渲染提交之后、绘制之前叫一次。 */
  settle() {
    // 换分支、换对话时，同一个节点会装上另一条消息：高度要重新量，但不必先放开。
    for (const [element, row] of this.rows) {
      const message = messageOf(element);
      if (message === row.message) continue;
      row.message = message;
      if (row.height !== null) row.stale = true;
    }
    const arrivals = this.arrivals.filter((element) => this.rows.has(element));
    this.arrivals = [];
    if (!arrivals.length) return this.measureLater();
    // 只在刚打开时占位：看到一半再来的，估计的高度会让正在看的内容跳走。
    if (!this.root && arrivals.length >= BULK_ROWS) {
      for (const element of arrivals.slice(0, -READY_ROWS)) {
        const row = this.rows.get(element);
        if (row) contain(element, row, ESTIMATED_HEIGHT, true);
      }
    }
    // 上面先占好位，再去读样式：反过来的话，这一读就会把整段对话排一遍。
    if (!this.root && !this.connect(arrivals[0])) {
      for (const [element, row] of this.rows) release(element, row);
      return;
    }
    this.measureLater();
  }

  private connect(element: HTMLElement): boolean {
    const root = scrollRootOf(element);
    if (!root) return false;
    this.root = root;
    this.lastWidth = root.clientWidth;
    this.near = new IntersectionObserver(this.onNear, { root, rootMargin: NEAR_MARGIN });
    for (const known of this.rows.keys()) this.near.observe(known);
    this.width = new ResizeObserver(() => {
      if (root.clientWidth === this.lastWidth) return;
      this.lastWidth = root.clientWidth;
      this.remeasureAll();
    });
    this.width.observe(root);
    document.fonts?.addEventListener?.("loadingdone", this.remeasureAll);
    return true;
  }

  disconnect() {
    this.cancelIdle?.();
    this.cancelIdle = null;
    this.near?.disconnect();
    this.width?.disconnect();
    document.fonts?.removeEventListener?.("loadingdone", this.remeasureAll);
    this.root?.removeAttribute(ROWS_UNSETTLED);
    this.near = null;
    this.width = null;
    this.root = null;
    for (const [element, row] of this.rows) release(element, row);
  }

  private onNear = (entries: IntersectionObserverEntry[]) => {
    for (const entry of entries) {
      const element = entry.target as HTMLElement;
      const row = this.rows.get(element);
      if (!row) continue;
      if (!entry.isIntersecting) {
        // 高度取自观察器自己量好的结果，不会再触发一次排版。
        const { height } = entry.boundingClientRect;
        if (row.height === null && height > 0) contain(element, row, height);
      } else if (row.height !== null) this.keepPosition(element, () => release(element, row));
    }
  };

  /**
   * 改动屏幕上方某一行的高度，正在看的内容不动。这些滚动区都关掉了浏览器自己的滚动锚定。
   * 直接跳到旧问题时，上一条回答可能横在屏幕上沿：它还是空白的，人看的是它下面，所以也算上方。
   */
  private keepPosition(element: HTMLElement, change: () => void) {
    const root = this.root;
    if (!root) return change();
    const before = element.getBoundingClientRect();
    const above = before.top < root.getBoundingClientRect().top;
    const { scrollTop } = root;
    change();
    if (!above) return;
    const grown = element.getBoundingClientRect().height - before.height;
    // 不到一个像素的是取整误差。写一次滚动位置就会打断正在进行的平滑滚动，没必要时不写。
    if (Math.abs(grown) < 1) return;
    // 要写成绝对位置：行变矮时，浏览器在排版时已经把滚动位置往回收过一次，再减就减了两遍。
    root.scrollTop = scrollTop + grown;
    root.dispatchEvent(new CustomEvent<number>(ROWS_SHIFTED, { detail: grown }));
  }

  /** 字体到了或者宽度变了：远处的高度都要重新量。 */
  private remeasureAll = () => {
    for (const row of this.rows.values()) if (row.height !== null) row.stale = true;
    this.measureLater();
  };

  private measureLater() {
    const unsettled = [...this.rows.values()].some((row) => row.stale);
    this.root?.toggleAttribute(ROWS_UNSETTLED, unsettled);
    if (this.cancelIdle || !unsettled) return;
    // 公式字体还没到，现在量的不准；到了会再叫一次（remeasureAll）。
    if (document.fonts?.status === "loading") return;
    this.cancelIdle = whenIdle(() => {
      this.cancelIdle = null;
      this.measure();
      this.measureLater();
    });
  }

  private measure() {
    const deadline = performance.now() + MEASURE_BUDGET_MS;
    // 从下往上：离正在看的地方近的先量。
    for (const [element, row] of [...this.rows].reverse()) {
      if (!row.stale || row.height === null) continue;
      this.keepPosition(element, () => {
        element.style.setProperty("content-visibility", "visible");
        contain(element, row, element.getBoundingClientRect().height);
      });
      if (performance.now() >= deadline) return;
    }
  }
}

/**
 * 给每一条「可能离屏」的行挂上返回的 ref。最后一问一答不要挂：正在变长的那条要一直正常排版。
 * 行里最后一个元素不能带下外边距：平时它会和下一行的间距合并，加了限制就合并不了，行会变高一截。
 */
export function useOffscreenRows() {
  const rowsRef = useRef<OffscreenRows | null>(null);

  const rowRef = useCallback((element: HTMLElement | null) => {
    if (!element || !supported()) return;
    const rows = (rowsRef.current ??= new OffscreenRows());
    rows.add(element);
    return () => rows.remove(element);
  }, []);

  useLayoutEffect(() => {
    rowsRef.current?.settle();
  });

  useEffect(
    () => () => {
      rowsRef.current?.disconnect();
      rowsRef.current = null;
    },
    [],
  );

  return rowRef;
}
