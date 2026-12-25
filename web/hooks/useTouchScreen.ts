"use client";

import { useSyncExternalStore } from "react";

/**
 * 主要靠手指操作的设备：手机，和**横着拿也一样**的平板。
 *
 * `useDevice()` 按宽度分，iPad 横过来有 1180 宽，会被当成电脑。凡是「这台设备有没有
 * 摄像头、手指够不够得着」这类事都看这里，不看宽度。接了鼠标的电脑（包括带触屏的
 * 笔记本）主指针是精确的，不算。
 */
const QUERY = "(pointer: coarse)";

function subscribe(onStoreChange: () => void): () => void {
  const query = window.matchMedia?.(QUERY);
  if (!query) return () => {};
  query.addEventListener("change", onStoreChange);
  return () => query.removeEventListener("change", onStoreChange);
}

export function isTouchScreen(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.(QUERY).matches === true;
}

export function useTouchScreen(): boolean {
  return useSyncExternalStore(subscribe, isTouchScreen, () => false);
}
