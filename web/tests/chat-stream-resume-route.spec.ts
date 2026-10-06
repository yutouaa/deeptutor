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
      "const localCursor = local && cachedChatTurnCursor(local);",
    );
    const gate = adapter.indexOf('type: options?.revalidate ? "REVALIDATE_SESSION"');
    expect(cursor).toBeGreaterThanOrEqual(0);
    expect(gate).toBeGreaterThan(cursor);
    expect(adapter).toMatch(
      /runner\.client\.setResumeState\(localCursor\.turnId, localCursor\.afterSeq\)/,
    );
    expect(adapter).toMatch(
      /if \(!runner\.client\.connected\) runner\.client\.connect\(\)/,
    );
    expect(adapter).toMatch(
      /\(\(local\.isStreaming \|\| local\.status === "running"\) &&\s*local\.activeTurnId\)/,
    );
  });
});
