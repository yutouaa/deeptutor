import { describe, expect, it } from "vitest";

import { studentTurnError } from "@/features/student-shell/turn-error";

const t = ((key: string) => key) as never;

describe("studentTurnError", () => {
  it("explains a quota that cannot cover the request, in place of the server's English", () => {
    const error = studentTurnError(
      {
        content: "Normal and add-on points cannot reserve this request",
        metadata: { plan_error_code: "admission_insufficient", error_code: "rejected" },
      },
      t,
    );
    expect(error.message).toBe(
      "Your remaining quota is not enough for this question. Please contact the administrator to top up.",
    );
    expect(error.message).not.toContain("add-on points");
    expect(error.code).toBe("admission_insufficient");
  });

  it("points to the administrator for a missing or expired plan", () => {
    expect(
      studentTurnError({ content: "x", metadata: { plan_error_code: "plan_missing" } }, t).message,
    ).toBe("No plan yet. Please contact the administrator to activate one.");
    expect(
      studentTurnError({ content: "x", metadata: { plan_error_code: "plan_expired" } }, t).message,
    ).toBe("Your plan has expired. Please contact the administrator to renew.");
  });

  it("keeps the photo-limit sentence, which the server already wrote for a student", () => {
    const sentence = "这个对话里的图片太多或太大。请新建一个对话，再发图片。";
    expect(
      studentTurnError({ content: sentence, metadata: { plan_error_code: "image_limit" } }, t),
    ).toEqual({ message: sentence, code: "" });
  });

  it("does not show an internal plan or meter failure, only a plain pointer and its code", () => {
    const error = studentTurnError(
      {
        content: "The final wire meter differs from the frozen plan",
        metadata: { plan_error_code: "meter_unavailable" },
      },
      t,
    );
    expect(error.message).toBe("Your study plan can't answer right now. Please contact the administrator.");
    expect(error.code).toBe("meter_unavailable");
  });

  it("asks to try again when the failure is one that can be retried", () => {
    expect(
      studentTurnError(
        { content: "Connection error.", metadata: { error_code: "provider_unavailable", retryable: true } },
        t,
      ),
    ).toEqual({
      message: "That didn't go through. Please try again in a moment.",
      code: "provider_unavailable",
    });
  });

  it("hides a raw provider error behind a plain sentence", () => {
    const error = studentTurnError(
      { content: "Error code: 401 - {'error': {'message': 'invalid api key'}}", metadata: {} },
      t,
    );
    expect(error.message).toBe(
      "No answer this time. Please try again, and contact the administrator if it keeps happening.",
    );
    expect(error.message).not.toContain("401");
    expect(error.code).toBe("");
  });

  it("copes with a missing event", () => {
    expect(studentTurnError(undefined, t).message).toContain("No answer this time");
  });
});
