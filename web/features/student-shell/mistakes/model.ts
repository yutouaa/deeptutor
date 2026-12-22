import { splitAnswerMarkers } from "@/features/chat/inline-answers/markers";
import type { NotebookEntry } from "@/lib/notebook-api";

/**
 * 学生的错题本：数据就是官方的「题库」记录（`/api/question-notebook`），放在学生自己的聊天库里，
 * 删学生账号时一起清掉。进来的记录有两种来源：
 *   - 出题卡片提交后答错的题（官方卡片自己写入，这里不管）；
 *   - 学生在聊天里点「收进错题本」收下的一段讲解（`question_type` 记成 `chat_saved`）。
 */
export const CHAT_SAVED_TYPE = "chat_saved";

/** 学生发的是一张照片、没有文字时，错题本里用这句占位（照片留在原来的对话里）。 */
export const PHOTO_QUESTION_TEXT = "（这道题是一张照片，回到那次对话可以看到。）";

const MAX_QUESTION_CHARS = 4_000;
const MAX_EXPLANATION_CHARS = 20_000;
/** 「再练一道」带进输入框的原题（或讲解）最多这么长，免得一整页长文塞满输入框。 */
const MAX_PRACTICE_QUOTE_CHARS = 600;

export type MistakeTab = "open" | "mastered";

/** 列表的筛选：只要答错（或收藏）的，按「待复习」「已掌握」分开。 */
export function mistakeFilter(tab: MistakeTab) {
  return {
    is_correct: false,
    resolved: tab === "mastered",
    sort: "recent" as const,
    limit: 200,
  };
}

export function isChatSaved(entry: Pick<NotebookEntry, "question_type">): boolean {
  return entry.question_type === CHAT_SAVED_TYPE;
}

/** 聊天里的一条消息，只取这里用到的几项（页面的消息类型比这大得多）。 */
export interface ChatLine {
  id?: number | string;
  role: string;
  content: string;
  attachments?: readonly unknown[];
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** 这条回答前面最近的一条学生发言（没找到就是 null）。 */
export function questionBefore(
  messages: readonly ChatLine[],
  answer: ChatLine,
): ChatLine | null {
  const index = messages.findIndex(
    (message) => message === answer || (answer.id != null && message.id === answer.id),
  );
  if (index <= 0) return null;
  for (let at = index - 1; at >= 0; at -= 1) {
    const candidate = messages[at];
    if (candidate && candidate.role === "user") return candidate;
  }
  return null;
}

export interface SaveDraft {
  session_id: string;
  question_id: string;
  question: string;
  explanation: string;
}

/**
 * 把一段回答和它前面的提问整理成要存的记录；数据不全（还没存盘的消息、找不到提问）就是 null。
 * 同一条回答每次整理出同一个 `question_id`，再点一次只是更新，不会收两份。
 */
export function draftFromAnswer(
  sessionId: string | null | undefined,
  messages: readonly ChatLine[],
  answer: ChatLine,
): SaveDraft | null {
  const session = (sessionId ?? "").trim();
  const id = answer.id;
  const persisted = typeof id === "number" ? Number.isInteger(id) && id > 0 : Boolean(id);
  const explanation = answer.content.trim();
  if (!session || !persisted || !explanation) return null;
  const asked = questionBefore(messages, answer);
  if (!asked) return null;
  const text = asked.content.trim();
  const question = text || (asked.attachments?.length ? PHOTO_QUESTION_TEXT : "");
  if (!question) return null;
  return {
    session_id: session,
    question_id: `chat-${String(id)}`,
    question: clip(question, MAX_QUESTION_CHARS),
    explanation: clip(explanation, MAX_EXPLANATION_CHARS),
  };
}

/**
 * 讲解里能给人看的部分：老师的回答里夹着 `[[answer:q1]]` 这种作答标记，聊天页会换成作答框，
 * 错题本里没有作答框，去掉就好。存进去的原文不动，以前收的也一样能看。
 */
export function readableExplanation(explanation: string | null | undefined): string {
  return splitAnswerMarkers(explanation ?? "")
    .map((part) => (part.type === "text" ? part.content : ""))
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** 「再练一道类似的」预填到聊天输入框的话：学生读一遍再自己发，不会自动发出去、不扣额度。 */
export function practicePrompt(
  entry: Pick<NotebookEntry, "question" | "question_type" | "explanation">,
): string {
  // 照片题没有题目文字，而新对话看不到那张照片：带上当时的讲解，老师才知道是哪种题。
  if (entry.question === PHOTO_QUESTION_TEXT) {
    const explanation = clip(readableExplanation(entry.explanation), MAX_PRACTICE_QUOTE_CHARS);
    return `有一道拍照问的题我还有点不明白，下面是当时的讲解。请照着这道题再出一道类似的题让我练，我答完你再讲。\n\n${explanation}`;
  }
  const quote = clip(entry.question.trim(), MAX_PRACTICE_QUOTE_CHARS);
  const lead = isChatSaved(entry)
    ? "下面这道题我还有点不明白。请照着它再出一道类似的题让我练，我答完你再讲。"
    : "下面这道题我做错了。请照着它再出一道类似的题让我练，我答完你再讲。";
  return `${lead}\n\n${quote}`;
}
