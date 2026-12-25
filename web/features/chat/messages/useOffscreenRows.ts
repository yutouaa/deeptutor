"use client";

import { startTransition, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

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
 * 打开旧对话时更进一步：只画最后一屏多一点，前面的回答先空着，按字数估一个高度占位
 * （`answersToDrawLater`、`AnswerRow`）。整段一次画完，慢手机上要卡住大半秒。随后趁空闲
 * 从近到远一条条画出来、量准，量的时候补上滚动位置，看着的内容不会动。人在滚的时候，快滚到的
 * 不等空闲、马上接着画；露到屏幕上还没画的，当场画。
 *
 * 浏览器不支持时什么也不做，全部照常画出来。
 */

/** 还没画的行带着这个属性，值是估计的高度。 */
export const LATE_ROW = "data-chat-row-late";
/** 每次空闲最多量这么久，至少量一条。 */
const MEASURE_BUDGET_MS = 8;
/** 人还在滚、或者甩出去还没停稳时不去量：量完要挪滚动位置，手机上的惯性会被它打断。 */
const SCROLL_PAUSE_MS = 200;
/** 刚画出来的回答，里面晚到的卡片、代码、图片还会让它长高：这么久以内的都补上滚动位置。 */
const SETTLE_MS = 2000;
/** 上下各留一屏，滚到之前就恢复正常。 */
const NEAR_MARGIN = "100% 0px";
/** 人在滚的时候，还差这么多屏就滚到的行马上接着画。 */
const AHEAD_SCREENS = 2;

interface Row {
  /** 现在写在样式里的高度；没有限制时为 null。 */
  height: number | null;
  /** 高度是估计的，或者因为字体、宽度、内容变了不再可信。 */
  stale: boolean;
  /** 这一行现在装的是哪条消息。 */
  message: string | undefined;
  /** 在屏幕上，或者离屏幕不到一屏。 */
  near: boolean;
  /** 还没画：叫它就画出里面的内容。画过了是 null。 */
  draw: (() => void) | null;
  /** 刚画出来、放开之后量到的高度；过了 `SETTLE_MS` 是 null。 */
  settling: number | null;
}

/** 正文字号 16 像素、行高 28 像素；聊天那一栏最宽 960 像素。 */
const estimatedHeight = (text: string): number => {
  const perLine = Math.max(10, (Math.min(window.innerWidth, 960) - 48) / 16);
  let lines = 0;
  for (const line of text.split("\n")) {
    // 两个半角字符约占一个汉字的宽度。
    const wide = line.trim().replace(/[\x20-\x7e]{2}/g, "x").length;
    if (wide) lines += Math.ceil(wide / perLine);
  }
  return Math.max(60, lines * 28);
};

/**
 * 刚打开一段对话时，哪些回答先不画。给出每一行的文字（从上到下），得到先不画的那些行估计
 * 有多高。最后一问一答总是直接画；往上够一屏了，再往前的才留到后面。
 */
export function answersToDrawLater(rows: readonly string[]): ReadonlyMap<number, number> {
  const later = new Map<number, number>();
  if (rows.length < 3 || !supported()) return later;
  let filled = 0;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const height = estimatedHeight(rows[index]);
    if (index < rows.length - 2 && filled >= window.innerHeight) later.set(index, height);
    filled += height;
  }
  return later;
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

/** 一行离滚动区露出来的部分有多远；有哪一点露在里面就是负数。 */
const distance = (row: DOMRectReadOnly, root: DOMRectReadOnly) =>
  Math.max(root.top - row.bottom, row.top - root.bottom);

const whenIdle = (run: () => void): (() => void) => {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(run, { timeout: 500 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(run, 30);
  return () => clearTimeout(id);
};

const messageOf = (element: HTMLElement) => element.dataset.chatMessageId;

/** 管一个滚动区里的若干行。和 React 无关，样式只由这里写；内容由每一行自己画（`draw`）。 */
class OffscreenRows {
  private rows = new Map<HTMLElement, Row>();
  private arrivals: HTMLElement[] = [];
  private root: HTMLElement | null = null;
  private near: IntersectionObserver | null = null;
  private width: ResizeObserver | null = null;
  private lastWidth = 0;
  private heights: ResizeObserver | null = null;
  private cancelIdle: (() => void) | null = null;
  /** 等人停下来再量。 */
  private pause: ReturnType<typeof setTimeout> | undefined;
  /** 趁空闲正在画的那一条，画完了才轮到下一条。 */
  private drawing: HTMLElement | null = null;
  /** 最后一屏已经画满。 */
  private filled = false;
  /** 人上一次滚动的时刻。 */
  private scrolledAt = -Infinity;

  add(element: HTMLElement, draw: () => void) {
    this.rows.set(element, {
      height: null,
      stale: false,
      message: messageOf(element),
      near: false,
      draw: element.hasAttribute(LATE_ROW) ? draw : null,
      settling: null,
    });
    this.arrivals.push(element);
    this.near?.observe(element);
  }

  remove(element: HTMLElement) {
    const row = this.rows.get(element);
    if (row) release(element, row);
    this.rows.delete(element);
    this.near?.unobserve(element);
    this.heights?.unobserve(element);
    if (this.drawing === element) {
      this.drawing = null;
      this.workLater();
    }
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
    if (!arrivals.length) return this.workLater();
    // 只在刚打开时先空着：看到一半再来的，估计的高度会让正在看的内容跳走。
    if (this.root) {
      for (const element of arrivals) this.rows.get(element)?.draw?.();
      return this.workLater();
    }
    for (const element of arrivals) {
      const row = this.rows.get(element);
      if (row?.draw) contain(element, row, Number(element.getAttribute(LATE_ROW)), true);
    }
    // 上面先占好位，再去读样式：反过来的话，这一读就会把整段对话排一遍。
    if (!this.connect(arrivals[0])) {
      for (const [element, row] of this.rows) {
        release(element, row);
        row.draw?.();
      }
      return;
    }
    this.fillScreen();
    this.workLater();
  }

  /** 某一行的内容刚画出来，还没上屏。 */
  drawn(element: HTMLElement) {
    if (this.drawing === element) this.drawing = null;
    const row = this.rows.get(element);
    if (!row?.draw) return;
    row.draw = null;
    if (row.near || !this.filled || this.onScreen(element)) {
      this.keepPosition(element, () => release(element, row));
      this.settleLater(element, row);
    }
    this.fillScreen();
    this.workLater();
  }

  /** 字数估高了，最后一屏会露出空着的行：在第一次上屏之前接着往上画，直到够一屏。 */
  private fillScreen() {
    const { root } = this;
    if (this.filled || !root) return;
    const next = this.late().at(-1);
    if (next) {
      const drawnBelow =
        root.scrollHeight -
        root.scrollTop -
        (next.getBoundingClientRect().bottom - root.getBoundingClientRect().top);
      if (drawnBelow < root.clientHeight) return this.rows.get(next)?.draw?.();
    }
    this.filled = true;
  }

  /** 还没画的行，从上到下。 */
  private late = () => [...this.rows].filter(([, row]) => row.draw).map(([element]) => element);

  /** 接下来该画哪一条：离屏幕最近的，一样近的先画下面的；都比 `within` 远就没有。 */
  private nearestLate(within: number): HTMLElement | null {
    const root = this.root?.getBoundingClientRect();
    let nearest: HTMLElement | null = null;
    for (const element of root ? this.late() : []) {
      const away = distance(element.getBoundingClientRect(), root!);
      if (away <= within) [nearest, within] = [element, away];
    }
    return nearest;
  }

  /** 放开之后再长高的那几步，在上屏之前补上滚动位置。 */
  private settleLater(element: HTMLElement, row: Row) {
    row.settling = element.getBoundingClientRect().height;
    this.heights?.observe(element);
    setTimeout(() => {
      row.settling = null;
      this.heights?.unobserve(element);
    }, SETTLE_MS);
  }

  private onHeights = (entries: ResizeObserverEntry[]) => {
    for (const { target } of entries) {
      const element = target as HTMLElement;
      const row = this.rows.get(element);
      if (!row || row.settling === null || row.height !== null) continue;
      const { top, height } = element.getBoundingClientRect();
      const grown = height - row.settling;
      row.settling = height;
      const { root } = this;
      if (!root || top >= root.getBoundingClientRect().top) continue;
      // 变矮又正好停在最底下：浏览器在排版时已经往回收过了。
      if (grown < 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 1) continue;
      this.shift(root.scrollTop, grown);
    }
  };

  private onScreen = (element: HTMLElement) =>
    !!this.root &&
    distance(element.getBoundingClientRect(), this.root.getBoundingClientRect()) < 0;

  /**
   * 已经露在屏幕上、还空着的，当场画完再上屏；画好了还藏着等量高度的，当场放开。
   * 比估计的矮，上面的就跟着露出来，所以画一条重新看一遍，直到没有露着的。
   */
  private showOnScreen() {
    const seen = new Set<HTMLElement>();
    const next = () =>
      [...this.rows].find(
        ([element, row]) =>
          (row.draw || row.stale) && !seen.has(element) && this.onScreen(element),
      );
    for (let found = next(); found; found = next()) {
      const [element, row] = found;
      seen.add(element);
      // 滚得快时观察器还没来得及报，先记上：画完就要放开，不能还藏着。
      row.near = true;
      if (row.draw) flushSync(row.draw);
      else this.keepPosition(element, () => release(element, row));
    }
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
    this.heights = new ResizeObserver(this.onHeights);
    document.fonts?.addEventListener?.("loadingdone", this.remeasureAll);
    root.addEventListener("wheel", this.onGesture, { passive: true });
    root.addEventListener("touchmove", this.onGesture, { passive: true });
    root.addEventListener("scroll", this.onScroll, { passive: true });
    return true;
  }

  disconnect() {
    clearTimeout(this.pause);
    this.cancelIdle?.();
    this.cancelIdle = null;
    this.near?.disconnect();
    this.width?.disconnect();
    this.heights?.disconnect();
    document.fonts?.removeEventListener?.("loadingdone", this.remeasureAll);
    this.root?.removeEventListener("wheel", this.onGesture);
    this.root?.removeEventListener("touchmove", this.onGesture);
    this.root?.removeEventListener("scroll", this.onScroll);
    this.root?.removeAttribute(ROWS_UNSETTLED);
    this.near = null;
    this.width = null;
    this.heights = null;
    this.root = null;
    for (const [element, row] of this.rows) release(element, row);
  }

  private onGesture = () => {
    this.scrolledAt = performance.now();
  };

  /** 只认接着手势来的（惯性）。跟着回答往下滚、我们自己挪的位置，都不算人在滚。 */
  private onScroll = () => {
    this.showOnScreen();
    if (!this.scrolling()) return;
    this.onGesture();
    // 手指甩着滚的时候浏览器一直不给空闲，等的话要满半秒才画得出一条。
    if (!this.drawing && this.root) this.drawNext(AHEAD_SCREENS * this.root.clientHeight);
  };

  private scrolling = () => performance.now() - this.scrolledAt < SCROLL_PAUSE_MS;

  private onNear = (entries: IntersectionObserverEntry[]) => {
    for (const entry of entries) {
      const element = entry.target as HTMLElement;
      const row = this.rows.get(element);
      if (!row) continue;
      row.near = entry.isIntersecting;
      // 还没画的不在这里管：露出来的下面当场画，快到了的本来就排在最前面。画完 `drawn` 会放开它。
      if (row.draw) continue;
      if (!entry.isIntersecting) {
        // 高度取自观察器自己量好的结果，不会再触发一次排版。
        const { height } = entry.boundingClientRect;
        if (row.height === null && height > 0) contain(element, row, height);
      } else if (row.height !== null) this.keepPosition(element, () => release(element, row));
    }
    this.showOnScreen();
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
    // 从改动之前的位置算起：行变矮时，浏览器在排版时已经把滚动位置往回收过一次，再减就减了两遍。
    if (above) this.shift(scrollTop, element.getBoundingClientRect().height - before.height);
  }

  private shift(from: number, grown: number) {
    // 不到一个像素的是取整误差。写一次滚动位置就会打断正在进行的平滑滚动，没必要时不写。
    if (!this.root || Math.abs(grown) < 1) return;
    this.root.scrollTop = from + grown;
    this.root.dispatchEvent(new CustomEvent<number>(ROWS_SHIFTED, { detail: grown }));
  }

  /** 字体到了或者宽度变了：远处的高度都要重新量。 */
  private remeasureAll = () => {
    for (const row of this.rows.values()) if (row.height !== null) row.stale = true;
    this.workLater();
  };

  private workLater() {
    const rows = [...this.rows.values()];
    const late = rows.some((row) => row.draw);
    // 公式字体还没到，现在量的不准；到了会再叫一次（remeasureAll）。画不用等。
    const measurable = document.fonts?.status !== "loading" && rows.some((row) => row.stale && !row.draw);
    this.root?.toggleAttribute(ROWS_UNSETTLED, late || rows.some((row) => row.stale));
    if (!this.root || this.cancelIdle) return;
    if (!(late && !this.drawing) && !(measurable && !this.scrolling())) {
      // 只剩要量的，人又还在滚：等他停下来再看。
      clearTimeout(this.pause);
      if (measurable) this.pause = setTimeout(() => this.workLater(), SCROLL_PAUSE_MS);
      return;
    }
    this.cancelIdle = whenIdle(() => {
      this.cancelIdle = null;
      if (measurable && !this.scrolling()) this.measure();
      else if (!this.drawing) this.drawNext();
      this.workLater();
    });
  }

  /** 画下一条。放在 transition 里：学生这时点什么、打什么字，都排在它前面。 */
  private drawNext(within = Infinity) {
    const element = this.nearestLate(within);
    const draw = element && this.rows.get(element)?.draw;
    if (!draw) return;
    this.drawing = element;
    startTransition(draw);
  }

  private measure() {
    const deadline = performance.now() + MEASURE_BUDGET_MS;
    // 从下往上：离正在看的地方近的先量。
    for (const [element, row] of [...this.rows].reverse()) {
      if (!row.stale || row.draw || row.height === null) continue;
      this.keepPosition(element, () => {
        element.style.setProperty("content-visibility", "visible");
        contain(element, row, element.getBoundingClientRect().height);
      });
      if (performance.now() >= deadline) return;
    }
  }
}

export type TrackRow = Pick<OffscreenRows, "drawn"> & {
  add: (element: HTMLElement, draw: () => void) => (() => void) | undefined;
};

/**
 * 给 `AnswerRow` 用的登记处，每一条「可能离屏」的行交给它一个。最后一问一答不要交：正在变长的
 * 那条要一直正常排版。行里最后一个元素不能带下外边距：平时它会和下一行的间距合并，加了限制
 * 就合并不了，行会变高一截。
 */
export function useOffscreenRows(): TrackRow {
  const rowsRef = useRef<OffscreenRows | null>(null);

  const [track] = useState<TrackRow>(() => ({
    add: (element, draw) => {
      if (!supported()) return;
      const rows = (rowsRef.current ??= new OffscreenRows());
      rows.add(element, draw);
      return () => rows.remove(element);
    },
    drawn: (element) => rowsRef.current?.drawn(element),
  }));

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

  return track;
}
