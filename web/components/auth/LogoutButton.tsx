"use client";

import { useState } from "react";
import Tooltip from "@/shared/ui/Tooltip";
import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { logout } from "@/lib/auth";
import { useAuthStatus } from "@/hooks/useAuthStatus";

interface LogoutButtonProps {
  collapsed?: boolean;
  /** Replaces the row's own look, for a sidebar whose rows are drawn another way. */
  className?: string;
}

export function LogoutButton({ collapsed = false, className }: LogoutButtonProps) {
  const router = useRouter();
  const { t } = useTranslation();
  const { enabled } = useAuthStatus();
  const [leaving, setLeaving] = useState(false);

  if (!enabled) return null;

  async function handleLogout() {
    setLeaving(true);
    await logout();
    router.replace("/login");
  }

  if (collapsed) {
    return (
      <Tooltip label={t("Sign out")} side="top">
        <button
          onClick={handleLogout}
          disabled={leaving}
          className="rounded-lg p-2 text-[var(--muted-foreground)] transition-colors hover:bg-background/50 hover:text-red-500 active:bg-background/50 disabled:opacity-50"
          aria-label={t("Sign out")}
        >
          <LogOut size={16} strokeWidth={1.5} />
        </button>
      </Tooltip>
    );
  }

  return (
    <button
      onClick={handleLogout}
      disabled={leaving}
      className={
        className ??
        "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] text-[var(--muted-foreground)] transition-colors hover:bg-background/50 hover:text-red-500 active:bg-background/50 disabled:opacity-50"
      }
    >
      <LogOut size={16} strokeWidth={1.5} />
      <span>{t("Sign out")}</span>
    </button>
  );
}
