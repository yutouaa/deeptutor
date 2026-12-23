import type { TFunction } from "i18next";
import type { StudentExperience, TroubledQuestion } from "./api";

/** 能选的几个时间段。 */
export const PERIODS = [
  { days: 1, label: "Last 24 hours" },
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
] as const;

/** 秒数写成人话：几秒的留一位小数，过了一分钟写成几分几秒。没有数就是「—」。 */
export function waitText(t: TFunction, seconds: number | null): string {
  if (seconds === null) return "—";
  if (seconds < 9.95) return t("{{value}} s", { value: seconds.toFixed(1) });
  const whole = Math.round(seconds);
  if (whole < 60) return t("{{value}} s", { value: whole });
  return t("{{minutes}} min {{seconds}} s", { minutes: Math.floor(whole / 60), seconds: whole % 60 });
}

export const percentText = (share: number | null) => (share === null ? "—" : `${Math.round(share * 100)}%`);

/** 一位学生的一句话结论：没答成的最要紧，其次是等得久。 */
export function verdict(student: StudentExperience): { tone: "ok" | "wait" | "bad" | "off"; label: string } {
  if (student.questions === 0) return { tone: "off", label: "No questions in this period" };
  if (student.failed > 0) return { tone: "bad", label: "Some questions got no answer" };
  if (student.slow > 0) return { tone: "wait", label: "Some long waits" };
  return { tone: "ok", label: "All answered normally" };
}

const MODE_LABEL: Record<string, string> = {
  deep_solve: "Solve a problem",
  deep_question: "Practice questions",
};

export const modeLabel = (mode: string) => MODE_LABEL[mode] ?? "Q&A";

/** 某一次没答成或等得久的提问，发生了什么。 */
export function troubleText(t: TFunction, question: TroubledQuestion): string {
  const total = waitText(t, question.total_seconds);
  if (question.outcome === "failed") {
    // 一家中转站都没问过：请求在发出去之前就被拦下了，等待时间没有意义。
    if (question.relays === 0) return t("Not sent: usually out of points, or the model is switched off");
    return question.wait_seconds === null
      ? t("No answer, gave up after {{time}}", { time: total })
      : t("Broke off partway, after {{time}}", { time: total });
  }
  if (question.wait_seconds === null) return t("Stopped by the student after {{time}} with no words yet", { time: total });
  return t("Waited {{time}} for the first word", { time: waitText(t, question.wait_seconds) });
}
