/**
 * 学生的年级：1 到 12 的整数，小学一年级 = 1，初一 = 7，高一 = 10，高三 = 12。
 * 和后端 `deeptutor/multi_user/student_grades.py` 同一张表，改一边要改另一边。
 */
export interface GradeOption {
  value: number;
  label: string;
}

export interface GradeGroup {
  label: string;
  options: readonly GradeOption[];
}

const PRIMARY = ["一", "二", "三", "四", "五", "六"];

export const GRADE_GROUPS: readonly GradeGroup[] = [
  {
    label: "小学",
    options: PRIMARY.map((digit, index) => ({ value: index + 1, label: `小学${digit}年级` })),
  },
  {
    label: "初中",
    options: [
      { value: 7, label: "初一" },
      { value: 8, label: "初二" },
      { value: 9, label: "初三" },
    ],
  },
  {
    label: "高中",
    options: [
      { value: 10, label: "高一" },
      { value: 11, label: "高二" },
      { value: 12, label: "高三" },
    ],
  },
];

const LABELS = new Map<number, string>(
  GRADE_GROUPS.flatMap((group) => group.options.map((option) => [option.value, option.label] as const)),
);

/** 没选或不认识的年级返回空串。 */
export function gradeLabel(grade: number | null | undefined): string {
  return grade == null ? "" : (LABELS.get(grade) ?? "");
}

/** `<select>` 的值转年级：空串是没选，不是 1 到 12 的整数也当没选。 */
export function parseGradeValue(raw: string): number | null {
  if (!/^\d{1,2}$/.test(raw)) return null;
  const value = Number(raw);
  return LABELS.has(value) ? value : null;
}
