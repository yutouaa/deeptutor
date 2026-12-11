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
  /** 正文字号和行距：外壳启动时读取账号保存的偏好。学生没有页面去改它，服务端也拒绝这个接口，读出来永远是默认值。 */
  savedTypography: boolean;
  /** Saving a conversation to a notebook. */
  notebookSave: boolean;
  /** 出题卡片上的收藏星标和归入错题本分类；错题本本身对学生是关的。 */
  questionBank: boolean;
  /** 日历：后台同步和到点提醒。学生没有日历页，服务端也拒绝这组接口。 */
  calendarReminders: boolean;
  /** 任务看板：后台同步和会话上的任务标记。学生没有看板页，服务端也拒绝这组接口。 */
  taskBoard: boolean;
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
  savedTypography: true,
  notebookSave: true,
  questionBank: true,
  calendarReminders: true,
  taskBoard: true,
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
  savedTypography: false,
  notebookSave: false,
  questionBank: false,
  calendarReminders: false,
  taskBoard: false,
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
