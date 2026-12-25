"use client";

import { useTranslation } from "react-i18next";
import Tooltip from "@/shared/ui/Tooltip";
import { limitToStudentCapabilities, studentModes } from "./modes";

/**
 * The three study modes as a row of buttons under the message box. Plain chat
 * is a mode like the others here — a student never has to know that, elsewhere,
 * "no mode" means conversation.
 */
export function StudentModeSwitch({
  capabilities,
  value,
  onChange,
  disabled = false,
}: {
  capabilities: ReadonlyArray<{ value: string }>;
  value: string;
  onChange: (capability: string) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const offered = new Set(limitToStudentCapabilities(capabilities).map((cap) => cap.value));
  const modes = studentModes(t).filter((mode) => offered.has(mode.capability));
  if (modes.length < 2) return null;
  return (
    <div
      role="radiogroup"
      aria-label={t("Study modes")}
      className="mt-2 flex flex-wrap items-center justify-center gap-1.5"
    >
      {modes.map((mode) => {
        const selected = mode.capability === (value || "");
        return (
          <Tooltip key={mode.capability || "chat"} label={mode.hint} side="top">
            <button
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange(mode.capability)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] transition-colors disabled:opacity-50 [@media(hover:none)]:h-11 [@media(hover:none)]:px-4 ${
                selected
                  ? "bg-[var(--primary)]/10 font-medium text-[var(--primary)]"
                  : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]/55 hover:text-[var(--foreground)]"
              }`}
            >
              <mode.icon size={14} strokeWidth={1.8} className="shrink-0" />
              {mode.label}
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}
