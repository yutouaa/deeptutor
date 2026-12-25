/**
 * An element that already sits in its new place slides there from its old one.
 *
 * Moves with a transform only, so nothing is laid out again while it runs.
 * CSS cannot cover this motion under `prefers-reduced-motion`, so it is skipped
 * here, as it is where `Element.animate` does not exist.
 */
export function slideFrom(element: HTMLElement | null, previousTop: number): void {
  if (!element || typeof element.animate !== "function") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const offset = previousTop - element.getBoundingClientRect().top;
  if (Math.abs(offset) < 1) return;
  element.animate([{ transform: `translateY(${offset}px)` }, { transform: "none" }], {
    duration: 240,
    easing: "cubic-bezier(0.16, 1, 0.3, 1)",
  });
}
