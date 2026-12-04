"use client";

import { useSyncExternalStore } from "react";
import {
  DEFAULT_SHELL_PROFILE,
  getShellProfile,
  subscribeShellProfile,
  type ShellProfile,
} from "@/lib/shell-profile";

/**
 * The shell this account sees: `student` for an invite-only student account,
 * `default` for everyone else. SSR and hydration render `default`, then adopt
 * what the server said (or what this browser remembered from the last visit).
 */
export function useShellProfile(): ShellProfile {
  return useSyncExternalStore(
    subscribeShellProfile,
    getShellProfile,
    () => DEFAULT_SHELL_PROFILE,
  );
}
