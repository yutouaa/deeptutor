import { BrainCircuit, MessageSquare, PenLine, type LucideIcon } from "lucide-react";
import type { TFunction } from "i18next";

/**
 * The three things a student can do, all of them the same chat page in a
 * different mode. The `capability` values are the ones the server admits for a
 * student (`STUDENT_CAPABILITIES` in `deeptutor/multi_user/student_access.py`);
 * the empty string is plain chat.
 */
export const STUDENT_CAPABILITY_VALUES: readonly string[] = ["", "deep_solve", "deep_question"];

export interface StudentMode {
  capability: string;
  label: string;
  hint: string;
  icon: LucideIcon;
}

export function studentModes(t: TFunction): StudentMode[] {
  return [
    {
      capability: "",
      label: t("Q&A"),
      hint: t("Ask anything about your homework"),
      icon: MessageSquare,
    },
    {
      capability: "deep_solve",
      label: t("Solve a problem"),
      hint: t("Get a worked solution, step by step"),
      icon: BrainCircuit,
    },
    {
      capability: "deep_question",
      label: t("Practice questions"),
      hint: t("Get new questions to practise with"),
      icon: PenLine,
    },
  ];
}

/** The capability list the chat shows a student, in the order above. */
export function limitToStudentCapabilities<T extends { value: string }>(
  capabilities: readonly T[],
): T[] {
  return STUDENT_CAPABILITY_VALUES.flatMap((value) =>
    capabilities.filter((capability) => capability.value === value),
  );
}

/**
 * The mode a starter group belongs to, so picking "practice" on the empty chat
 * also switches to practice questions instead of leaving the student in Q&A.
 *
 * "solve" stays in Q&A on purpose: its starters ask for a hint at each step and
 * no final answer, which is what the tutoring rules there do. `deep_solve`
 * writes the whole solution, so it is only ever the student's own pick (and the
 * parent page counts it).
 */
export function capabilityForStarter(group: string): string | null {
  switch (group) {
    case "explain":
    case "solve":
      return "";
    case "practice":
      return "deep_question";
    default:
      return null;
  }
}
