export interface CachedChatTurnState {
  activeTurnId: string | null;
  lastSeq: number;
  isStreaming: boolean;
  status: string;
}

export interface ChatResumeCursor {
  turnId: string;
  afterSeq: number;
}

/** Return the durable cursor that can resume a locally live chat turn. */
export function cachedChatTurnCursor(
  session: CachedChatTurnState,
): ChatResumeCursor | null {
  const turnId = session.activeTurnId?.trim() || "";
  if (!turnId || (!session.isStreaming && session.status !== "running")) {
    return null;
  }
  const lastSeq = Number.isFinite(session.lastSeq)
    ? Math.max(0, Math.floor(session.lastSeq))
    : 0;
  return { turnId, afterSeq: lastSeq };
}
