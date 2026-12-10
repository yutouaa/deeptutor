import { browserStorage } from "@/shared/storage";

/**
 * Which shell an account sees.
 *
 * - `student` — the invite-only student product: chat, history, quota, account.
 * - `default` — everyone else (administrators and every other preset).
 *
 * The answer comes from the server-side account preset in
 * `GET /api/auth/status`. This module only *remembers* it so the right sidebar
 * paints on the first frame of a reload instead of flashing the full one. It is
 * never a security boundary: the server decides what a student may call, and a
 * stale remembered value is corrected the moment the status resolves.
 */
export type ShellProfile = "student" | "default";

const STORAGE_NAME = "deeptutor.shell-profile";

export const DEFAULT_SHELL_PROFILE: ShellProfile = "default";

interface StatusLike {
  authenticated?: boolean;
  role?: string;
  is_admin?: boolean;
  preset?: string | null;
}

/** The shell for an `/api/auth/status` answer. Administrators never get it. */
export function shellProfileForStatus(
  status: StatusLike | null | undefined,
): ShellProfile {
  if (!status?.authenticated) return DEFAULT_SHELL_PROFILE;
  if (status.is_admin || status.role === "admin") return DEFAULT_SHELL_PROFILE;
  return status.preset === "student" ? "student" : DEFAULT_SHELL_PROFILE;
}

function isShellProfile(value: unknown): value is ShellProfile {
  return value === "student" || value === "default";
}

function readHint(): ShellProfile | null {
  if (typeof window === "undefined") return null;
  const stored = browserStorage.readRaw("local", STORAGE_NAME);
  return isShellProfile(stored) ? stored : null;
}

let current: ShellProfile | null = null;
const listeners = new Set<() => void>();

/** The shell to render now: what the server last said, else what we remember. */
export function getShellProfile(): ShellProfile {
  return current ?? readHint() ?? DEFAULT_SHELL_PROFILE;
}

export function subscribeShellProfile(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_NAME) return;
    // Another tab signed in as someone else; follow it until our own status
    // check says otherwise.
    current = null;
    listener();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

function setShellProfile(next: ShellProfile): void {
  const changed = getShellProfile() !== next;
  current = next;
  if (typeof window !== "undefined") browserStorage.writeRaw("local", STORAGE_NAME, next);
  if (changed) listeners.forEach((listener) => listener());
}

/**
 * Record the profile an `/api/auth/status` answer implies. `null` (backend
 * unreachable) says nothing, so the last known shell stays.
 */
export function rememberShellProfile(status: StatusLike | null | undefined): void {
  if (status === null || status === undefined) return;
  setShellProfile(shellProfileForStatus(status));
}

/**
 * Drop only the persisted hint (sign-in and sign-out boundaries). The shell on
 * screen stays as it is until the next status answer, so signing out never
 * flashes the full sidebar on the way to the login page.
 */
export function clearShellProfileHint(): void {
  if (typeof window === "undefined") return;
  browserStorage.removeRaw("local", STORAGE_NAME);
}

/** Test seam: forget everything, in memory and on disk. */
export function resetShellProfileForTests(): void {
  current = null;
  clearShellProfileHint();
}
