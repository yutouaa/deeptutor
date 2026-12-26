"use client";

import { useEffect, useRef, useState } from "react";

/** 图要画多宽：量外面那个框，框变宽变窄跟着变。量不到（测试环境）就按 640。 */
export function useBoxWidth<T extends HTMLElement>() {
  const box = useRef<T>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const node = box.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => setWidth(Math.max(240, entries[0].contentRect.width)));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [box, width] as const;
}
