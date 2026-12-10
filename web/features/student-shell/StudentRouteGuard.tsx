"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuthStatus } from "@/hooks/useAuthStatus";
import { useShellProfile } from "@/hooks/useShellProfile";
import { useFirstLogin } from "./first-login";
import {
  STUDENT_ACCOUNT_PATH,
  STUDENT_HOME,
  isStudentRouteAllowed,
} from "./routes";

/** Where a student on *pathname* should be instead, or null if they are fine. */
export function studentRedirectTarget(
  pathname: string | null | undefined,
  mustChangePassword: boolean,
): string | null {
  const onAccount = isStudentRouteAllowed(pathname) && (pathname ?? "").startsWith(STUDENT_ACCOUNT_PATH);
  if (mustChangePassword && !onAccount) return `${STUDENT_ACCOUNT_PATH}?change=1`;
  if (!isStudentRouteAllowed(pathname)) return STUDENT_HOME;
  return null;
}

/**
 * Sends a student away from pages that are not theirs (and to the password
 * form until they have set their own). For anyone else it renders its children
 * and does nothing.
 *
 * This is the courtesy half of the boundary: it spares a student a dead end.
 * The server refuses those surfaces regardless of what this component does.
 */
export function StudentRouteGuard({ children }: { children: ReactNode }) {
  const profile = useShellProfile();
  const pathname = usePathname();
  const router = useRouter();
  const student = profile === "student";
  const { userId } = useAuthStatus();
  const firstLogin = useFirstLogin(student ? userId : null);
  const target = student ? studentRedirectTarget(pathname, firstLogin.mustChangePassword) : null;

  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);

  if (target) return null;
  return <>{children}</>;
}
