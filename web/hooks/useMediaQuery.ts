"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * 样式里的 `@media` 在脚本里的同一个答案，窗口一变就跟着变。只在「两种样子差得太多，不该都画出来
 * 再藏掉一种」时用；能用样式解决的用样式。服务端、以及没有 `matchMedia` 的地方答「否」。
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const media = window.matchMedia?.(query);
      if (!media) return () => {};
      media.addEventListener("change", onStoreChange);
      return () => media.removeEventListener("change", onStoreChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(query).matches === true,
    () => false,
  );
}
