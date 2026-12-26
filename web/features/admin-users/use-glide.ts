"use client";

import { useCallback, useLayoutEffect, useRef } from "react";

const EASE = "cubic-bezier(0.2, 0, 0, 1)";

interface Before {
  moved: string;
  focused: boolean;
  spots: Map<string, DOMRect>;
}

/**
 * 改了年级，学生会换到另一组。改之前调 `remember` 记下每张卡片（`data-glide`）在哪儿，画完新的再从
 * 老地方滑过来，眼睛跟得上；系统设了「减少动态效果」就直接到位。
 */
export function useGlide() {
  const root = useRef<HTMLDivElement>(null);
  const before = useRef<Before | null>(null);

  const remember = useCallback((moved: string) => {
    const spots = new Map<string, DOMRect>();
    let focused = false;
    root.current?.querySelectorAll<HTMLElement>("[data-glide]").forEach((node) => {
      spots.set(node.dataset.glide ?? "", node.getBoundingClientRect());
      if (node.dataset.glide === moved) focused = node.contains(document.activeElement);
    });
    before.current = { moved, focused, spots };
  }, []);

  useLayoutEffect(() => {
    const was = before.current;
    if (!was || !root.current) return;
    before.current = null;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const shift = (node: HTMLElement) => {
      const from = was.spots.get(node.dataset.glide ?? "");
      const to = node.getBoundingClientRect();
      return from ? { x: from.left - to.left, y: from.top - to.top } : null;
    };
    root.current.querySelectorAll<HTMLElement>("[data-glide]").forEach((node) => {
      const isMoved = node.dataset.glide === was.moved;
      // 换了组，这张卡片是重新画的：键盘焦点跟着它走，不掉回页面开头。
      if (isMoved && was.focused) node.querySelector("select")?.focus({ preventScroll: true });
      if (still || !node.animate) return;
      const own = shift(node);
      if (!own) {
        node.animate({ opacity: [0, 1] }, { duration: 220, easing: EASE });
        return;
      }
      // 组自己也在挪的，组里的卡片只补剩下的那一段。
      const panel = node.parentElement?.closest<HTMLElement>("[data-glide]");
      const carried = panel ? shift(panel) : null;
      const x = own.x - (carried?.x ?? 0);
      const y = own.y - (carried?.y ?? 0);
      if (Math.abs(x) < 1 && Math.abs(y) < 1) return;
      node.animate(
        // 正在换组的那张浮在别的上面。
        { transform: [`translate(${x}px, ${y}px)`, "none"], ...(isMoved && { zIndex: [20, 20] }) },
        { duration: isMoved ? 420 : 280, easing: EASE },
      );
    });
  });

  return { root, remember };
}
