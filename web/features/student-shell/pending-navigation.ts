"use client";

import { useCallback, useState, type MouseEvent } from "react";
import { usePathname } from "next/navigation";

/**
 * 点了侧栏里的一项，到新页面出来之前：那一项先亮起来，抽屉等换了页再收
 * （AppShell 一见地址变了就收）。以前是先收抽屉，网慢时露出来的还是原来那页，
 * 学生会以为没点上。点的就是当前页时没有换页可等，当场收。
 */
export function usePendingNavigation(close: () => void) {
  const pathname = usePathname();
  const [pending, setPending] = useState<string | null>(null);
  const [seenPathname, setSeenPathname] = useState(pathname);
  if (seenPathname !== pathname) {
    setSeenPathname(pathname);
    setPending(null);
  }
  const start = useCallback(
    (target: string, event?: MouseEvent) => {
      // 在新标签页打开，这一页不会动。
      if (event && (event.metaKey || event.ctrlKey || event.shiftKey)) return;
      if (target === pathname) {
        // 改主意点回当前页：前一次没换成的页也不再等了。
        setPending(null);
        close();
      } else setPending(target);
    },
    [close, pathname],
  );
  /** 去了别处（新对话、首页）：等着的那一项不再亮着。 */
  const cancel = useCallback(() => setPending(null), []);
  return { pathname, pending, start, cancel };
}

export type PendingNavigation = ReturnType<typeof usePendingNavigation>;

export function isOpen({ pathname, pending }: PendingNavigation, path: string): boolean {
  return (pending ?? pathname).startsWith(path);
}
