"use client";

import { useCallback, useEffect, useRef } from "react";

/** 接着实体键盘的 iPad 底部也有一条快捷栏（约 60px），屏幕键盘最矮也在 200px 以上。 */
const KEYBOARD_MIN_HEIGHT = 150;

export interface ViewportSize {
  width: number;
  height: number;
}

/** 同一个宽度下见过的最大高度，就是没有键盘时的高度；转屏后宽度变了，重新记。 */
export function tallestViewport(previous: ViewportSize | null, now: ViewportSize): ViewportSize {
  return previous && Math.abs(previous.width - now.width) < 1 && previous.height > now.height
    ? previous
    : now;
}

function visibleSize(): ViewportSize {
  const viewport = window.visualViewport;
  // 双指放大后 visualViewport 只报看得见的那一小块，乘回来才是没放大时的尺寸。
  return viewport
    ? { width: viewport.width * viewport.scale, height: viewport.height * viewport.scale }
    : { width: window.innerWidth, height: window.innerHeight };
}

/**
 * 「现在屏幕键盘是不是开着」，要用的时候问一下。
 *
 * 浏览器没有直接的答案，只能看可视区矮了多少。iPad 上页面本身不变矮（`clientHeight`
 * 还是整屏），安卓上页面跟着一起变矮（`interactiveWidget: resizes-content`），所以还要
 * 记着同一宽度下见过的最大高度。没有触屏的电脑永远答「没有」。
 */
export function useOnScreenKeyboard(): () => boolean {
  const tallest = useRef<ViewportSize | null>(null);

  useEffect(() => {
    const remember = () => {
      tallest.current = tallestViewport(tallest.current, visibleSize());
    };
    remember();
    const viewport = window.visualViewport ?? window;
    viewport.addEventListener("resize", remember);
    return () => viewport.removeEventListener("resize", remember);
  }, []);

  return useCallback(() => {
    if (!window.matchMedia?.("(pointer: coarse)").matches) return false;
    const now = visibleSize();
    const full = Math.max(
      document.documentElement.clientHeight,
      tallestViewport(tallest.current, now).height,
    );
    return full - now.height > KEYBOARD_MIN_HEIGHT;
  }, []);
}
