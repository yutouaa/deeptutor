import type { LLMSelection } from "@/features/chat/model/protocol";
import { sameLLMSelection, type LLMOption } from "@/lib/llm-options";

/**
 * A student never sees a model picker: the plan names the model, and the page
 * quietly uses it. This chooses which one when the plan lists several, and
 * repairs a saved choice the plan no longer offers (a renewed plan, an old
 * browser draft) so sending is never blocked by a picker that is not there.
 *
 * Reasoning-effort overrides are dropped: they belong to the picker.
 */
export function pickStudentModel(
  options: readonly LLMOption[],
  current: LLMSelection | null,
  activeDefault: LLMSelection | null,
): LLMSelection | null {
  if (options.length === 0) return null;
  const chosen =
    options.find((option) => sameLLMSelection(option, current)) ??
    options.find((option) => sameLLMSelection(option, activeDefault)) ??
    options.find((option) => option.is_active_default) ??
    options[0];
  return { profile_id: chosen.profile_id, model_id: chosen.model_id };
}

/** Whether the model this selection points at can read photos. */
export function modelReadsImages(
  options: readonly LLMOption[],
  selection: LLMSelection | null,
): boolean {
  if (!selection) return false;
  return options.some(
    (option) => sameLLMSelection(option, selection) && option.supports_vision === true,
  );
}
