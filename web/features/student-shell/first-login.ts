"use client";

import { useEffect, useSyncExternalStore } from "react";
import { getProfile } from "@/lib/profile-api";
import { browserStorage } from "@/shared/storage";

/**
 * First sign-in: an administrator creates a student's account with a starting
 * password, so the first thing a student does is set their own and read the AI
 * content notice. The server only records that the password is still the
 * assigned one (`must_change_password`); making the student deal with it first
 * is this module's job, and a plain redirect is enough for that.
 */
interface FirstLoginState {
  /** The account the answer below belongs to. */
  userId: string | null;
  checked: boolean;
  mustChangePassword: boolean;
}

const UNKNOWN: FirstLoginState = { userId: null, checked: false, mustChangePassword: false };

let state: FirstLoginState = UNKNOWN;
const listeners = new Set<() => void>();

function publish(next: FirstLoginState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const snapshot = () => state;

/** The student set their own password; stop sending them back to do it. */
export function markPasswordChanged(): void {
  publish({ ...state, checked: true, mustChangePassword: false });
}

/**
 * Whether *userId* still has to change the assigned password. Asks the server
 * once per account per page load; `null` (not a student, or not known yet)
 * checks nothing.
 */
export function useFirstLogin(userId: string | null): FirstLoginState {
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    if (!userId || state.userId === userId) return;
    publish({ userId, checked: false, mustChangePassword: false });
    void getProfile()
      .then((profile) => ({ ok: true, mustChange: Boolean(profile.must_change_password) }))
      // A profile that cannot be read must not lock the student out of the chat.
      .catch(() => ({ ok: false, mustChange: false }))
      .then(({ mustChange }) => {
        if (state.userId === userId) publish({ userId, checked: true, mustChangePassword: mustChange });
      });
  }, [userId]);
  return userId && current.userId === userId ? current : UNKNOWN;
}

const ACK_PREFIX = "deeptutor.ai-notice-ack:";

/** Whether this browser has already shown *userId* the AI content notice. */
export function hasAcknowledgedAiNotice(userId: string | null): boolean {
  if (!userId) return false;
  return browserStorage.readRaw("local", `${ACK_PREFIX}${userId}`) === "1";
}

export function acknowledgeAiNotice(userId: string | null): void {
  if (!userId) return;
  browserStorage.writeRaw("local", `${ACK_PREFIX}${userId}`, "1");
}
