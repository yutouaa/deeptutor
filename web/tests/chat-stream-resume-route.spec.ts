import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { cachedChatTurnCursor } from "../lib/chat-stream-resume";

describe("chat stream route resume", () => {
  it("keeps the active turn cursor for a cached streaming session", () => {
    expect(
      cachedChatTurnCursor({
        activeTurnId: " turn-42 ",
        lastSeq: 17.9,
        isStreaming: true,
        status: "running",
      }),
    ).toEqual({ turnId: "turn-42", afterSeq: 17 });
  });

  it("leaves a live cache without a turn id on server cold recovery", () => {
    expect(
      cachedChatTurnCursor({
        activeTurnId: null,
        lastSeq: 99,
        isStreaming: true,
        status: "running",
      }),
    ).toBeNull();
  });

  it("resumes before the revalidate snapshot gate and avoids a second subscribe", () => {
    const adapter = readFileSync("features/chat/ChatStateAdapter.tsx", "utf8");
    const cursor = adapter.indexOf(
      "const localCursor = liveLocal && cachedChatTurnCursor(liveLocal);",
    );
    // 官方 dev（v1.7.6 之后）把"丢弃过期快照"收进了 canApplyRevalidation；续接必须排在它前面，
    // 否则进行中的对话只会被静默丢掉快照而不会重连。
    const gate = adapter.indexOf(
      "!canApplyRevalidation(stateRef.current.sessions[key], reconcileFrom)",
    );
    expect(cursor).toBeGreaterThanOrEqual(0);
    expect(gate).toBeGreaterThan(cursor);
    expect(adapter).toMatch(
      /resumeRunner\.client\.setResumeState\(localCursor\.turnId, localCursor\.afterSeq\)/,
    );
    expect(adapter).toMatch(
      /if \(!resumeRunner\.client\.connected\) resumeRunner\.client\.connect\(\)/,
    );
  });
});
