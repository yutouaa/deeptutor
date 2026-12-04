/**
 * "The plan balance may have changed." Readers of the plan snapshot listen so
 * a finished reply updates the sidebar's quota card and the composer's
 * admission check without waiting for the next poll.
 */
export const PLAN_REFRESH_EVENT = "deeptutor:plan-refresh";

export function announcePlanChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(PLAN_REFRESH_EVENT));
}
