"use client";

import { useShellProfile } from "@/hooks/useShellProfile";
import { useUiLayout } from "@/hooks/useUiLayout";
import { studentSlots } from "@/features/student-shell/slots";
import type { UiLayout } from "@/lib/ui-layout";
import { classicSlots } from "./classic";
import { modernSlots } from "./modern";
import type { SidebarShellProps, UiLayoutSlots } from "./types";

const UI_LAYOUT_SLOTS: Record<UiLayout, UiLayoutSlots> = {
  classic: classicSlots,
  modern: modernSlots,
};

function useSlots(): UiLayoutSlots {
  const layout = useUiLayout();
  // A student's shell follows the account, not the layout preference.
  const profile = useShellProfile();
  return profile === "student" ? studentSlots : UI_LAYOUT_SLOTS[layout];
}

// Shared code renders these and never the variants' components directly.

export function LayoutSidebarShell(props: SidebarShellProps) {
  const { SidebarShell } = useSlots();
  return <SidebarShell {...props} />;
}

export function LayoutPageBar() {
  const { PageBar } = useSlots();
  return PageBar ? <PageBar /> : null;
}

export function LayoutLearningHome() {
  const { LearningHome } = useSlots();
  return <LearningHome />;
}
