/**
 * 一道题标掉或删掉时的动作：卡片先淡出（样式在 MistakeCard），再从列表里拿掉，
 * 同一帧里下面的卡片从原来的位置平移上来。只动 opacity 和 transform，不去动高度。
 */

/** 和 globals.css 的 --motion-base 一样长。 */
const FADE_MS = 180;
const SLIDE_MS = 200;
/** 和 globals.css 里 dt-detail-in 同一条曲线。 */
const EASING = "cubic-bezier(0.16, 1, 0.3, 1)";

interface Spot {
  node: Element;
  top: number;
}

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function reducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
}

/** 这张卡下面、拿掉它之后会出现在屏幕里的那几张现在在哪；更远的看不见，不去量。 */
function spotsBelow(card: Element): Spot[] {
  const limit = window.innerHeight + card.getBoundingClientRect().height;
  const spots: Spot[] = [];
  for (let node = card.nextElementSibling; node; node = node.nextElementSibling) {
    const { top } = node.getBoundingClientRect();
    if (top > limit) break;
    spots.push({ node, top });
  }
  return spots;
}

function slideFrom(spots: Spot[]): void {
  const moved = spots.map(({ node, top }) => ({
    node,
    offset: top - node.getBoundingClientRect().top,
  }));
  for (const { node, offset } of moved) {
    if (Math.abs(offset) < 1 || typeof node.animate !== "function") continue;
    node.animate([{ transform: `translateY(${offset}px)` }, { transform: "none" }], {
      duration: SLIDE_MS,
      easing: EASING,
    });
  }
}

/**
 * 等卡片淡出，拿掉它，让下面的滑上来；全部停稳才 resolve。`remove` 要当场改好 DOM（flushSync）。
 * 系统里开了「减少动态效果」就不淡也不滑，但最后那一小段照样等：调用方靠它挡住紧跟着的第二下点击。
 */
export async function leaveList(card: Element | null, remove: () => void): Promise<void> {
  const still = reducedMotion();
  if (!still) await wait(FADE_MS);
  const spots = card && !still ? spotsBelow(card) : [];
  remove();
  slideFrom(spots);
  await wait(SLIDE_MS);
}
