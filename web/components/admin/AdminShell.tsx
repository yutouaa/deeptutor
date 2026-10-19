"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { fetchAuthStatus } from "@/lib/auth";
import { LayoutDashboard, ShieldCheck, Users, ListChecks } from "lucide-react";

const nav = [
  { href: "/admin", key: "Admin overview", icon: LayoutDashboard },
  { href: "/admin/users", key: "Student users", icon: Users },
  { href: "/admin/access", key: "Authorization", icon: ShieldCheck },
  { href: "/admin/plans", key: "Plans and add-ons", icon: ListChecks },
] as const;

/** Hallmark · admin desktop shell · existing theme tokens and fonts only. */
export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useTranslation();
  const [state, setState] = useState<"checking" | "allowed" | "forbidden">("checking");

  useEffect(() => {
    let active = true;
    fetchAuthStatus().then((status) => {
      if (!active) return;
      if (!status?.authenticated) {
        router.replace(`/login?next=${encodeURIComponent(pathname || "/admin")}`);
        return;
      }
      setState(status.role === "admin" ? "allowed" : "forbidden");
    });
    return () => {
      active = false;
    };
  }, [pathname, router]);

  if (state === "checking") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--background)] text-sm text-[var(--muted-foreground)]" role="status">
        {t("Loading admin workspace")}
      </div>
    );
  }

  if (state === "forbidden") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--background)] px-6">
        <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--card)] p-8 text-center shadow-sm">
          <ShieldCheck className="mx-auto mb-4 text-[var(--muted-foreground)]" size={30} strokeWidth={1.6} />
          <h1 className="font-serif text-xl font-semibold text-[var(--foreground)]">{t("No permission")}</h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("Only the administrator can access this workspace.")}</p>
          <Link className="mt-6 inline-flex rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-medium text-[var(--primary-foreground)]" href="/">
            {t("Back to home")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen min-w-0 bg-[var(--background)] text-[var(--foreground)]">
      <aside className="flex w-[232px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--secondary)] px-3 py-4">
        <Link href="/admin" className="mb-8 flex items-center gap-2 px-2" aria-label="DeepTutor">
          <Image src="/logo.png" alt="DeepTutor" width={24} height={24} className="h-6 w-6 rounded-md" />
          <span className="font-serif text-base font-semibold tracking-tight">DeepTutor</span>
        </Link>
        <p className="mb-2 px-2 text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--muted-foreground)]">{t("Administrator")}</p>
        <nav className="space-y-1" aria-label={t("Admin navigation")}>
          {nav.map(({ href, key, icon: Icon }) => {
            const active = href === "/admin" ? pathname === href : pathname.startsWith(href);
            return (
              <Link key={href} href={href} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${active ? "bg-[var(--accent)] font-medium text-[var(--foreground)]" : "text-[var(--muted-foreground)] hover:bg-[var(--background)]/70 hover:text-[var(--foreground)]"}`}>
                <Icon size={17} strokeWidth={active ? 2 : 1.7} />
                <span>{t(key)}</span>
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto border-t border-[var(--border)] px-2 pt-3">
          <Link href="/" className="text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]">{t("Back to learning")}</Link>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1280px] px-8 py-8">{children}</div>
      </main>
    </div>
  );
}

export default AdminShell;
