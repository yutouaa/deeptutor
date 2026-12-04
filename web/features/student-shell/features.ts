"use client";

import { useShellProfile } from "@/hooks/useShellProfile";
import type { ShellProfile } from "@/lib/shell-profile";

/**
 * What the chat surface offers, as one set of switches.
 *
 * Everything is on for the default shell. The student shell turns most of it
 * off: it is a plain tutoring chat, not a workbench. These switches only
 * decide what is *drawn*. What a student may actually call is decided on the
 * server (`deeptutor/multi_user/student_access.py`), so a switch left on by
 * mistake never grants anything.
 *
 * A shared component asks `useShellFeatures()` for the one switch it needs and
 * never asks which shell is active.
 */
export interface ShellFeatures {
  /** True only in the student shell; for copy and flows that differ wholesale. */
  student: boolean;
  /** Model and reasoning pickers in the composer. */
  modelPicker: boolean;
  /** The "+" materials menu, knowledge chip and the @ mention list. */
  materials: boolean;
  /** Tray under the composer: skills, connectors, partners, personas, create. */
  composerTray: boolean;
  /** Microphone dictation. */
  voice: boolean;
  /** Anything but images may be attached. */
  documentAttachments: boolean;
  /** Token, cache and cost figures under a reply. */
  usageStats: boolean;
  /** Context-window gauge in the composer. */
  contextBudget: boolean;
  /** Activity / viewer side panel and the Markdown note tab. */
  activityPanel: boolean;
  /** "Customize this page" and the per-page layout editor. */
  pageCustomize: boolean;
  /** Saving a conversation to a notebook. */
  notebookSave: boolean;
  /** One-line "ideas for you" under an empty chat. Each one is a model call. */
  personalSuggestions: boolean;
  /** A predicted next message written after every reply. Also a model call. */
  askHint: boolean;
  /** Starter groups offered on an empty chat. */
  starterGroups: readonly string[];
  /** Quiz / research style modes ask for a confirmed setup card first. */
  capabilityConfigGate: boolean;
}

const ALL_STARTER_GROUPS = ["explain", "solve", "practice", "plan", "research"] as const;

export const DEFAULT_SHELL_FEATURES: ShellFeatures = {
  student: false,
  modelPicker: true,
  materials: true,
  composerTray: true,
  voice: true,
  documentAttachments: true,
  usageStats: true,
  contextBudget: true,
  activityPanel: true,
  pageCustomize: true,
  notebookSave: true,
  personalSuggestions: true,
  askHint: true,
  starterGroups: ALL_STARTER_GROUPS,
  capabilityConfigGate: true,
};

export const STUDENT_SHELL_FEATURES: ShellFeatures = {
  student: true,
  modelPicker: false,
  materials: false,
  composerTray: false,
  voice: false,
  documentAttachments: false,
  usageStats: false,
  contextBudget: false,
  activityPanel: false,
  pageCustomize: false,
  notebookSave: false,
  personalSuggestions: false,
  askHint: false,
  starterGroups: ["explain", "solve", "practice"],
  capabilityConfigGate: false,
};

export function shellFeaturesFor(profile: ShellProfile): ShellFeatures {
  return profile === "student" ? STUDENT_SHELL_FEATURES : DEFAULT_SHELL_FEATURES;
}

export function useShellFeatures(): ShellFeatures {
  return shellFeaturesFor(useShellProfile());
}
