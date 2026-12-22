import { describe, expect, it } from "vitest";
import type { LLMOption } from "@/lib/llm-options";
import { modelReadsImages, pickStudentModel } from "@/features/student-shell/model";
import {
  STUDENT_CAPABILITY_VALUES,
  capabilityForStarter,
  limitToStudentCapabilities,
  studentModes,
} from "@/features/student-shell/modes";

const option = (model_id: string, extra: Partial<LLMOption> = {}): LLMOption => ({
  profile_id: "plan",
  model_id,
  profile_name: "Plan",
  model_name: model_id,
  model: model_id,
  provider: "relay",
  is_active_default: false,
  ...extra,
});

describe("pickStudentModel", () => {
  const options = [option("a"), option("b", { is_active_default: true }), option("c")];

  it("keeps a saved choice the plan still offers, dropping any reasoning override", () => {
    expect(pickStudentModel(options, { profile_id: "plan", model_id: "c", reasoning_effort: "high" }, null)).toEqual({
      profile_id: "plan",
      model_id: "c",
    });
  });

  it("repairs a choice the plan no longer offers with the account default, then the flagged one, then the first", () => {
    const gone = { profile_id: "plan", model_id: "retired" };
    expect(pickStudentModel(options, gone, { profile_id: "plan", model_id: "c" })).toEqual({ profile_id: "plan", model_id: "c" });
    expect(pickStudentModel(options, gone, null)).toEqual({ profile_id: "plan", model_id: "b" });
    expect(pickStudentModel([option("a"), option("c")], null, null)).toEqual({ profile_id: "plan", model_id: "a" });
  });

  it("has nothing to choose when the plan lists no model", () => {
    expect(pickStudentModel([], null, null)).toBeNull();
  });
});

describe("modelReadsImages", () => {
  const options = [option("text"), option("vision", { supports_vision: true })];

  it("looks only at the model that is actually selected", () => {
    expect(modelReadsImages(options, { profile_id: "plan", model_id: "vision" })).toBe(true);
    expect(modelReadsImages(options, { profile_id: "plan", model_id: "text" })).toBe(false);
    expect(modelReadsImages(options, { profile_id: "plan", model_id: "missing" })).toBe(false);
    expect(modelReadsImages(options, null)).toBe(false);
  });
});

describe("student modes", () => {
  const catalog = ["", "deep_research", "deep_question", "visualize", "deep_solve", "math_animator"].map((value) => ({ value }));

  it("keeps the three study modes, in the student's order", () => {
    expect(limitToStudentCapabilities(catalog).map((cap) => cap.value)).toEqual(["", "deep_solve", "deep_question"]);
    expect(STUDENT_CAPABILITY_VALUES).toEqual(["", "deep_solve", "deep_question"]);
  });

  it("offers only what the catalog really has", () => {
    expect(limitToStudentCapabilities([{ value: "" }, { value: "visualize" }]).map((cap) => cap.value)).toEqual([""]);
  });

  it("labels each mode with words, not the engine's names", () => {
    const t = ((key: string) => key) as never;
    const modes = studentModes(t);
    expect(modes.map((mode) => mode.capability)).toEqual(["", "deep_solve", "deep_question"]);
    expect(modes.map((mode) => mode.label)).toEqual(["Q&A", "Solve a problem", "Practice questions"]);
  });

  it("sends a starter to its own mode", () => {
    expect(capabilityForStarter("explain")).toBe("");
    // The "solve" starters ask for hints, so they must not open the mode that
    // writes the whole solution.
    expect(capabilityForStarter("solve")).toBe("");
    expect(capabilityForStarter("practice")).toBe("deep_question");
    expect(capabilityForStarter("research")).toBeNull();
  });
});
