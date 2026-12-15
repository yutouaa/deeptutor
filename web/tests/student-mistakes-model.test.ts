import assert from "node:assert/strict";
import test from "node:test";

import {
  CHAT_SAVED_TYPE,
  PHOTO_QUESTION_TEXT,
  draftFromAnswer,
  isChatSaved,
  mistakeFilter,
  practicePrompt,
  questionBefore,
  type ChatLine,
} from "@/features/student-shell/mistakes/model";

// 错题本里「收进来」的那一步：哪条回答配哪句提问、什么时候不收。

const user = (id: number, content: string, attachments?: unknown[]): ChatLine => ({
  id,
  role: "user",
  content,
  attachments,
});
const bot = (id: number | undefined, content: string): ChatLine => ({ id, role: "assistant", content });

test("a saved answer comes with the question the student asked just before it", () => {
  const first = bot(2, "先把括号展开。");
  const messages = [user(1, "2(x+3)=14 怎么解"), first, user(3, "再来一道"), bot(4, "好的，下一题。")];
  assert.equal(questionBefore(messages, first)?.content, "2(x+3)=14 怎么解");
  const draft = draftFromAnswer("s1", messages, first);
  assert.deepEqual(draft, {
    session_id: "s1",
    question_id: "chat-2",
    question: "2(x+3)=14 怎么解",
    explanation: "先把括号展开。",
  });
  // 同一条回答每次整理出同一个编号，再点一次只会更新同一条记录。
  assert.equal(draftFromAnswer("s1", messages, first)?.question_id, "chat-2");
  assert.equal(draftFromAnswer("s1", messages, messages[3]!)?.question, "再来一道");
});

test("a photo-only question is saved with a placeholder, not left empty", () => {
  const answer = bot(2, "这是一道三角形的题。");
  const draft = draftFromAnswer("s1", [user(1, "  ", [{ type: "image" }]), answer], answer);
  assert.equal(draft?.question, PHOTO_QUESTION_TEXT);
});

test("nothing is saved until the answer is stored and has something to keep", () => {
  const stored = bot(2, "讲解");
  const messages = [user(1, "题"), stored];
  assert.equal(draftFromAnswer("", messages, stored), null);
  assert.equal(draftFromAnswer(null, messages, stored), null);
  // 流还没结束的回答没有服务器编号（本地临时编号是负数或没有）。
  assert.equal(draftFromAnswer("s1", [user(1, "题"), bot(undefined, "讲解")], bot(undefined, "讲解")), null);
  assert.equal(draftFromAnswer("s1", [user(1, "题"), bot(-5, "讲解")], bot(-5, "讲解")), null);
  assert.equal(draftFromAnswer("s1", [user(1, "题"), bot(2, "   ")], bot(2, "   ")), null);
  // 前面没有学生的发言：不知道这是回答哪道题。
  assert.equal(draftFromAnswer("s1", [stored], stored), null);
  // 学生什么也没写、也没带照片。
  assert.equal(draftFromAnswer("s1", [user(1, " "), stored], stored), null);
});

test("very long text is cut before it is stored", () => {
  const answer = bot(2, "解".repeat(30_000));
  const draft = draftFromAnswer("s1", [user(1, "题".repeat(9_000)), answer], answer);
  assert.ok(draft);
  assert.ok(draft.question.length <= 4_001);
  assert.ok(draft.explanation.length <= 20_001);
});

test("the list asks for wrong answers only, split by mastered or not", () => {
  assert.deepEqual(mistakeFilter("open"), { is_correct: false, resolved: false, sort: "recent", limit: 200 });
  assert.equal(mistakeFilter("mastered").resolved, true);
  assert.equal(mistakeFilter("mastered").is_correct, false);
});

test("practice again hands over a sentence to read, with the question quoted", () => {
  const quiz = practicePrompt({ question: "3+5=?", question_type: "choice" });
  assert.match(quiz, /做错了/);
  assert.match(quiz, /3\+5=\?/);
  const saved = practicePrompt({ question: "解方程", question_type: CHAT_SAVED_TYPE });
  assert.match(saved, /还有点不明白/);
  const photo = practicePrompt({ question: PHOTO_QUESTION_TEXT, question_type: CHAT_SAVED_TYPE });
  assert.ok(!photo.includes("照片"));
  const long = practicePrompt({ question: "长".repeat(2_000), question_type: "choice" });
  assert.ok(long.length < 700);
  assert.equal(isChatSaved({ question_type: CHAT_SAVED_TYPE }), true);
  assert.equal(isChatSaved({ question_type: "choice" }), false);
});
