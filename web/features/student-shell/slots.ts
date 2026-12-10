import type { UiLayoutSlots } from "@/features/ui-layout/types";
import { StudentSidebarShell } from "./StudentSidebarShell";

function NoLearningHome() {
  return null;
}

/**
 * The student shell's slots. It is not a `UiLayout` (classic / modern are the
 * two product UIs a person can switch between); a student's shell follows the
 * account, not a preference, so `ui-layout/slots.tsx` picks it by profile.
 */
export const studentSlots: UiLayoutSlots = {
  SidebarShell: StudentSidebarShell,
  PageBar: null,
  LearningHome: NoLearningHome,
};
