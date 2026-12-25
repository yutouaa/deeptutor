import { getSession, type SessionDetail } from "@/lib/session-api";

/**
 * 点开一段旧对话时，和换页面同时去取它的内容。
 *
 * 不这样的话是排着队来的：先取新页面、起页面，页面起来了才去取对话，手机网络上要多等一个来回。
 * 取到的只给接下来打开它的那一次用，用过就丢；取到之后没人来用，过几秒也作废，免得谁拿到旧的内容。
 */
const FRESH_MS = 5_000;

interface EarlyFetch {
  sessionId: string;
  detail: Promise<SessionDetail>;
  stop: AbortController;
  /** 取到之后开始计时，到点作废；还在路上时没有。 */
  expiry?: ReturnType<typeof setTimeout>;
}

let started: EarlyFetch | null = null;

function discard(early: EarlyFetch) {
  if (started === early) started = null;
  clearTimeout(early.expiry);
  early.stop.abort();
}

export function fetchSessionEarly(sessionId: string): void {
  // 连着点了两下，前一份还在路上：接着用它。
  if (started?.sessionId === sessionId && !started.expiry) return;
  if (started) discard(started);
  const stop = new AbortController();
  const early: EarlyFetch = { sessionId, stop, detail: getSession(sessionId, stop.signal) };
  started = early;
  early.detail.then(
    () => {
      if (started === early) early.expiry = setTimeout(() => discard(early), FRESH_MS);
    },
    // 没取到就当没取过，页面起来后自己再取一次。
    () => discard(early),
  );
}

/** 取走刚才提前取的那一份；没有、不是这一段、或者放久了就是 undefined。`signal` 停掉它。 */
export function takeEarlySession(
  sessionId: string,
  signal: AbortSignal,
): Promise<SessionDetail> | undefined {
  const early = started;
  if (!early) return undefined;
  if (early.sessionId !== sessionId) {
    discard(early);
    return undefined;
  }
  started = null;
  clearTimeout(early.expiry);
  signal.addEventListener("abort", () => early.stop.abort(signal.reason), { once: true });
  return early.detail;
}
