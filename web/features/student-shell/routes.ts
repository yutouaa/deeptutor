/**
 * Pages a student can open. Everything else is sent back to the chat.
 *
 * This is the deny-by-default half that lives in the browser, and it is only
 * about not showing a dead end. The server refuses every other surface for a
 * student on its own (`deeptutor/api/routers/auth.py`, `require_learning_surface`),
 * so typing a URL by hand gets a 403 there even if this list were wrong.
 */
export const STUDENT_HOME = "/chat";

export const STUDENT_ACCOUNT_PATH = "/account";

const STUDENT_ROUTES: readonly string[] = [STUDENT_HOME, STUDENT_ACCOUNT_PATH];

function normalize(pathname: string | null | undefined): string {
  const path = (pathname ?? "").split(/[?#]/)[0] ?? "";
  const trimmed = path.replace(/\/+$/, "");
  return trimmed || "/";
}

export function isStudentRouteAllowed(pathname: string | null | undefined): boolean {
  const path = normalize(pathname);
  // `/` has one destination (the chat) and is redirected before it renders.
  if (path === "/") return true;
  return STUDENT_ROUTES.some((route) => path === route || path.startsWith(`${route}/`));
}
