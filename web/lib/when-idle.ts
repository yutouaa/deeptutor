/**
 * Run something the page will want soon but does not need yet, once the main
 * thread has a gap. Safari has no `requestIdleCallback`; there a fixed delay
 * stands in. Skipped when the browser asks for less data. Returns the cancel.
 */
export function whenIdle(run: () => void, delayMs = 1200): () => void {
  if (typeof window === "undefined") return () => undefined;
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean };
  };
  if (connection?.saveData) return () => undefined;
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(run, { timeout: delayMs * 3 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, delayMs);
  return () => window.clearTimeout(id);
}
