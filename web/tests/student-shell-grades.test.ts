import assert from "node:assert/strict";
import test from "node:test";
import { GRADE_GROUPS, gradeLabel, parseGradeValue } from "../features/student-shell/grades";

test("the grade table covers 1 to 12 once each, in order", () => {
  const values = GRADE_GROUPS.flatMap((group) => group.options.map((option) => option.value));
  assert.deepEqual(values, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

test("labels match the backend table", () => {
  assert.equal(gradeLabel(1), "小学一年级");
  assert.equal(gradeLabel(6), "小学六年级");
  assert.equal(gradeLabel(7), "初一");
  assert.equal(gradeLabel(9), "初三");
  assert.equal(gradeLabel(10), "高一");
  assert.equal(gradeLabel(12), "高三");
  assert.equal(gradeLabel(null), "");
  assert.equal(gradeLabel(undefined), "");
  assert.equal(gradeLabel(13), "");
});

test("a select value turns into a grade or into not set", () => {
  assert.equal(parseGradeValue(""), null);
  assert.equal(parseGradeValue("8"), 8);
  assert.equal(parseGradeValue("12"), 12);
  assert.equal(parseGradeValue("0"), null);
  assert.equal(parseGradeValue("13"), null);
  assert.equal(parseGradeValue("八"), null);
  assert.equal(parseGradeValue("08"), 8);
});
