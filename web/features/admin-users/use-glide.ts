"use client";

import { useCallback, useLayoutEffect, useRef } from "react";

const EASE = "cubic-bezier(0.2, 0, 0, 1)";

interface Before {
  moved: string;
  /** 焦点正在这张卡片上；`keyboard` 是用键盘挪过来的。 */
  focused: boolean;
  keyboard: boolean;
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
    root.current?.querySelectorAll<HTMLElement>("[data-glide]").forEach((node) => {
      spots.set(node.dataset.glide ?? "", node.getBoundingClientRect());
    });
    const active = document.activeElement;
    before.current = {
      moved,
      focused: active?.closest<HTMLElement>("[data-glide]")?.dataset.glide === moved,
      keyboard: active?.matches(":focus-visible") === true,
      spots,
    };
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
    const cards = [...root.current.querySelectorAll<HTMLElement>("[data-glide]")];
    const movedCard = cards.find((node) => node.dataset.glide === was.moved);
    if (movedCard && was.focused) {
      // 换了组，这张卡片是重新画的：焦点跟着它走，不掉回页面开头。用键盘的人接着还要按，得看得见它；
      // 用鼠标、手指的人多半去点下一个，页面留在原地。
      movedCard.querySelector("select")?.focus({ preventScroll: true });
      if (was.keyboard) movedCard.scrollIntoView?.({ block: "nearest" });
    }
    cards.forEach((node) => {
      const isMoved = node === movedCard;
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
