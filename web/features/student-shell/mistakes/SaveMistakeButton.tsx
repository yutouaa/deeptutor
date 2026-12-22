"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BookmarkCheck, BookmarkPlus } from "lucide-react";
import { RoughActionButton } from "@/features/chat/messages/RoughActionButton";
import { upsertNotebookEntry } from "@/lib/notebook-api";
import { CHAT_SAVED_TYPE, draftFromAnswer, type ChatLine } from "./model";

type SaveState = "idle" | "saving" | "saved" | "failed";

/**
 * 学生回答下面的小书签：把这段讲解和它前面的提问收进错题本。
 * 只写学生自己的聊天库，不调用模型、不扣额度；同一条回答再点一次只是更新同一条记录。
 */
export function SaveMistakeButton({
  sessionId,
  messages,
  answer,
}: {
  sessionId: string | null | undefined;
  messages: readonly ChatLine[];
  answer: ChatLine;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<SaveState>("idle");
  const draft = draftFromAnswer(sessionId, messages, answer);
  // 还没存盘的回答（流还没结束）收不进去：等它有了编号，书签才出现。
  if (!draft) return null;

  const save = () => {
    if (state === "saving") return;
    setState("saving");
    void upsertNotebookEntry({
      session_id: draft.session_id,
      origin_type: "conversation",
      question_id: draft.question_id,
      question: draft.question,
      question_type: CHAT_SAVED_TYPE,
      explanation: draft.explanation,
      is_correct: false,
      result: "incorrect",
    })
      .then(() => setState("saved"))
      .catch(() => setState("failed"));
  };

  const label =
    state === "saved"
      ? t("Saved to your mistake book")
      : state === "failed"
        ? t("Could not save. Please try again.")
        : t("Save to your mistake book");

  return (
    <RoughActionButton
      icon={state === "saved" ? BookmarkCheck : BookmarkPlus}
      label={label}
      onClick={save}
      disabled={state === "saving"}
    />
  );
}
