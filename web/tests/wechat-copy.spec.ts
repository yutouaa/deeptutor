import { describe, expect, it } from "vitest";

import { botStateText, formatWhen, safeQrSvg, wechatProblemText } from "@/features/wechat/copy";

const t = ((key: string) => key) as Parameters<typeof wechatProblemText>[0];

describe("safeQrSvg", () => {
  const plain = '<svg viewBox="0 0 10 10"><path d="M0 0h10v10H0z"/></svg>';

  it("keeps a plain path drawing, with or without the xml header", () => {
    expect(safeQrSvg(plain)).toBe(plain);
    expect(safeQrSvg(`<?xml version='1.0' encoding='UTF-8'?>\n${plain}`)).toContain("<svg");
    expect(safeQrSvg(`  ${plain}\n`)).toBe(plain);
  });

  it.each([
    ["nothing", ""],
    ["plain text", "https://example.com"],
    ["html", "<div><svg></svg></div>"],
    ["a script", '<svg><script>alert(1)</script></svg>'],
    ["an event handler", '<svg onload="alert(1)"><path d="M0 0"/></svg>'],
    ["a link", '<svg><a href="javascript:alert(1)"><path d="M0 0"/></a></svg>'],
    ["an embedded image", '<svg><image href="https://evil.example/x.png"/></svg>'],
    ["foreign content", "<svg><foreignObject><div/></foreignObject></svg>"],
  ])("refuses %s", (_name, value) => {
    expect(safeQrSvg(value)).toBe("");
  });

  it("copes with a missing value", () => {
    expect(safeQrSvg(undefined)).toBe("");
    expect(safeQrSvg(null)).toBe("");
  });
});

describe("wechatProblemText", () => {
  it("gives every code the server can send a sentence of its own", () => {
    const codes = [
      "disabled",
      "not_student",
      "slot_taken",
      "guardian_required",
      "too_many",
      "owner_in_use",
      "wechat_unreachable",
      "network",
      "unknown_bot",
      "storage",
    ];
    const sentences = codes.map((code) => wechatProblemText(t, code));
    expect(new Set(sentences).size).toBe(codes.length);
    expect(sentences.every((text) => text.length > 10)).toBe(true);
  });

  it("treats a replaced bot that has gone like a bot that has gone", () => {
    expect(wechatProblemText(t, "unknown_replace")).toBe(wechatProblemText(t, "unknown_bot"));
  });

  it("falls back to one plain sentence for anything it does not know", () => {
    expect(wechatProblemText(t, "getupdates-rejected")).toBe("Something went wrong. Please try again.");
    expect(wechatProblemText(t, "")).toBe("Something went wrong. Please try again.");
  });
});

describe("formatWhen", () => {
  it("writes a date and time, and nothing for a missing or broken value", () => {
    expect(formatWhen("2026-12-14T08:30:00Z", "en")).toMatch(/2026/);
    expect(formatWhen(null, "en")).toBe("");
    expect(formatWhen(undefined, "en")).toBe("");
    expect(formatWhen("not a date", "en")).toBe("");
  });
});

describe("botStateText", () => {
  it("names the step each kind of bot is waiting on, in the same words on both pages", () => {
    expect(botStateText(t, { role: "student", state: "pending" })).toBe("Waiting to pair");
    expect(botStateText(t, { role: "parent", state: "pending" })).toBe("Waiting for the parent to agree");
    expect(botStateText(t, { role: "student", state: "needs_rescan" })).toBe("Needs a new scan");
    expect(botStateText(t, { role: "parent", state: "needs_rescan" })).toBe("Needs a new scan");
    expect(botStateText(t, { role: "student", state: "active" })).toBe("Connected");
    expect(botStateText(t, { role: "parent", state: "active" })).toBe("Connected");
  });
});
