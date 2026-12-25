"use client";

import { useModules, moduleRouteAvailable } from "@/hooks/useModules";
import { useTranslation } from "react-i18next";
import { usePathname } from "next/navigation";

import { capabilityForPath } from "@/lib/capability-routes";

import { AccessPending, RequireCapability } from "./RequireCapability";

/**
 * Route-level gate: derives the required model capability from the current
 * pathname and locks the page when the user lacks it. Mounted once per authed
 * layout group, so direct-URL access to a gated feature is covered too.
 */
export default function CapabilityGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const capability = capabilityForPath(pathname);
  const { modules, error, reload } = useModules();
  const { t } = useTranslation();
  // Modules are read again on every window focus. A failed re-read keeps the
  // last answer: a phone that is still reconnecting must not lose the page.
  if (!modules) {
    return error ? (
      <div className="p-6">
        <button
          type="button"
          onClick={reload}
          className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-[13px] font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]"
        >
          {t("Retry")}
        </button>
      </div>
    ) : (
      <AccessPending />
    );
  }
  if (!moduleRouteAvailable(pathname, modules)) {
    return <p className="p-6">{t("This module is not installed or is disabled.")}</p>;
  }
  return (
    <RequireCapability capability={capability}>{children}</RequireCapability>
  );
}
