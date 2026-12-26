"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import Wordmark from "@/components/brand/Wordmark";
import { fetchAuthStatus } from "@/lib/auth";
import { HEADER_BUTTON_PRIMARY } from "@/components/ui/page-kit";
import { cn, EmptyState, Skeleton } from "@/shared/ui";
import {
  ArrowLeft,
  LayoutDashboard,
  ShieldCheck,
  Users,
  ListChecks,
  MessageCircle,
  UserPlus,
  Gauge,
  ChartColumn,
  Activity,
} from "lucide-react";

const nav = [
  { href: "/admin", key: "Admin overview", icon: LayoutDashboard },
  { href: "/admin/data", key: "Data overview", icon: ChartColumn },
  { href: "/admin/users", key: "Student users", icon: Users },
  { href: "/admin/signup", key: "Student sign-up", icon: UserPlus },
  { href: "/admin/access", key: "Authorization", icon: ShieldCheck },
  { href: "/admin/plans", key: "Plans and add-ons", icon: ListChecks },
  { href: "/admin/experience", key: "Student experience", icon: Gauge },
  { href: "/admin/wechat", key: "WeChat bots", icon: MessageCircle },
  { href: "/admin/server", key: "Server", icon: Activity },
] as const;

/** 后台外壳：侧栏（窄屏时是顶部两行）和正文的宽度。侧栏的长相照官方设置页的侧栏。 */
export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useTranslation();
  const [state, setState] = useState<"checking" | "allowed" | "forbidden">("checking");
  const navRef = useRef<HTMLElement>(null);
  const navSettledRef = useRef(false);

  // 手机上导航是横向滑动的一行：切页后把当前页的标签滑到中间，
  // 否则最右边的「套餐与加包」只露出半个字。放得下的时候（平板、电脑）这里什么也不做。
  useEffect(() => {
    const nav = navRef.current;
    const current = nav?.querySelector<HTMLElement>('a[aria-current="page"]');
    if (!nav || !current || nav.scrollWidth <= nav.clientWidth) return;
    const navBox = nav.getBoundingClientRect();
    const box = current.getBoundingClientRect();
    // 刚打开时直接就位；之后换页时滑过去，刚点的标签不会突然换个位置。
    const smooth =
      navSettledRef.current && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    navSettledRef.current = true;
    nav.scrollTo({
      left: nav.scrollLeft + (box.left - navBox.left) - (navBox.width - box.width) / 2,
      behavior: smooth ? "smooth" : "auto",
    });
  }, [pathname, state]);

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

  if (state === "forbidden") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--background)] px-6">
        <EmptyState
          icon={<ShieldCheck size={20} strokeWidth={1.8} />}
          title={t("No permission")}
          description={t("Only the administrator can access this workspace.")}
          action={
            <Link className={HEADER_BUTTON_PRIMARY} href="/">
              {t("Back to home")}
            </Link>
          }
        />
      </div>
    );
  }

  // 手机和竖着拿的平板（1024 以下）侧栏变成顶部：第一行是品牌和「返回学习区」，第二行是
  // 导航，手机上可横向滑动；平板上不画图标，九个标签才排得下一行。平板竖屏留 232px 给侧栏的话，
  // 表格就只剩 500 多。1024 起还是左侧固定栏。DOM 只有一套，靠 grid / flex 换位置。
  // html 和 body 都是 overflow: hidden，页面不会自己滚：手机上由这一层滚（顶部跟着滚走，
  // 屏幕矮），平板以上由 main 滚（导航一直在）。少了这一层，长页面用滚轮和手指都到不了底。
  // 正文多宽、左右留多少只在这里定一次（最宽 1024、居中）：各页自己写宽度的话，切页时标题会左右跳。
  return (
    <div data-admin-shell className="flex h-dvh min-w-0 flex-col overflow-y-auto overscroll-contain bg-[var(--background)] text-[var(--foreground)] md:overflow-hidden lg:flex-row">
      <aside className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b border-[var(--border)] bg-[var(--secondary)] px-3 pb-2 pt-3 md:px-7 lg:flex lg:w-[232px] lg:flex-col lg:items-stretch lg:gap-0 lg:overflow-y-auto lg:border-b-0 lg:border-r lg:px-3 lg:py-4">
        <Link href="/admin" className="col-start-1 row-start-1 flex items-center gap-2 px-2 lg:mb-6 lg:px-2.5" aria-label="DeepTutor">
          <Wordmark height={22} priority />
        </Link>
        <p className="hidden px-2.5 pb-1.5 text-[12px] font-medium text-[var(--muted-foreground)] lg:block">{t("Administrator")}</p>
        <nav ref={navRef} className="col-span-2 row-start-2 -mx-1 flex gap-1 overflow-x-auto px-1 pb-1 sm:max-lg:gap-0.5 lg:mx-0 lg:block lg:space-y-0.5 lg:overflow-visible lg:p-0" aria-label={t("Admin navigation")}>
          {nav.map(({ href, key, icon: Icon }) => {
            const active = href === "/admin" ? pathname === href : pathname.startsWith(href);
            return (
              // 字号、间距、图标和官方设置页的侧栏（SettingsNav）一样。
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-2 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--ring)] sm:max-lg:gap-1.5 [@media(hover:none)]:min-h-11",
                  active
                    ? "bg-[var(--accent)] font-medium text-[var(--foreground)]"
                    : "text-[var(--foreground)] hover:bg-accent/60 active:bg-accent/60",
                )}
              >
                <Icon size={15} strokeWidth={1.8} className="shrink-0 sm:max-lg:hidden" />
                <span>{t(key)}</span>
              </Link>
            );
          })}
        </nav>
        <div className="col-start-2 row-start-1 lg:mt-auto lg:pt-3">
          <Link
            href="/"
            className="inline-flex min-h-9 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-2 text-[13px] text-[var(--muted-foreground)] outline-none transition-colors hover:bg-accent/60 hover:text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--ring)] lg:flex [@media(hover:none)]:min-h-11"
          >
            <ArrowLeft size={15} strokeWidth={1.8} className="shrink-0" />
            {t("Back to learning")}
          </Link>
        </div>
      </aside>
      <main className="min-h-0 min-w-0 flex-1 max-md:flex-none md:overflow-y-auto md:overscroll-contain">
        <div className="mx-auto w-full max-w-[1088px] px-4 py-5 md:px-8 md:py-8 md:max-lg:py-6">
          {state === "checking" ? (
            <div role="status">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="mt-3 h-4 w-72 max-w-full" />
              <Skeleton className="mt-6 h-40 rounded-xl" />
              <span className="sr-only">{t("Loading admin workspace")}</span>
            </div>
          ) : (
            children
          )}
        </div>
      </main>
    </div>
  );
}

export default AdminShell;
