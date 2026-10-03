import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

function source(file: string): string {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

test("assistant replies render public thinking in a foldable card", () => {
  const response = source("components/common/AssistantResponse.tsx");
  assert.match(response, /import ModelThinkingCard/);
  assert.match(response, /segment\.kind === "think"/);
  assert.match(response, /<ModelThinkingCard/);
});

test("subagent transcripts keep reasoning events available to the foldable UI", () => {
  const transcript = source("components/chat/home/SubagentRunTranscript.tsx");
  assert.match(
    transcript,
    /case "reasoning":\s*return \([\s\S]*?\{text\}[\s\S]*?\);/,
  );
});

test("trace summaries retain thinking text for the public foldable trace", () => {
  const trace = source("features/chat/trace/TracePresentation.tsx");
  assert.match(trace, /getTraceText\(callEvents, \["thinking"\]\)/);
  assert.match(trace, /Thought/);
});
