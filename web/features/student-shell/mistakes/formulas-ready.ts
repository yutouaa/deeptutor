import { preloadMarkdownMath } from "@/components/common/markdown-math-loader";
import { preloadRichMarkdownRenderer } from "@/components/common/rich-markdown-loader";

const MAX_WAIT_MS = 1_500;

/**
 * 排公式要的两个文件下好了没有。不等它们，卡片会先露出 `$\frac{3}{5}$` 这种源码，
 * 一闪之后再排版，高度跟着变。下不来或太慢就不等了：题目本身永远看得到。
 */
export function formulasReady(): Promise<void> {
  const loaded = Promise.all([preloadRichMarkdownRenderer(), preloadMarkdownMath()]).then(
    () => undefined,
    () => undefined,
  );
  const enough = new Promise<void>((resolve) => window.setTimeout(resolve, MAX_WAIT_MS));
  return Promise.race([loaded, enough]);
}
