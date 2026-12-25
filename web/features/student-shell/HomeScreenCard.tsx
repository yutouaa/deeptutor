"use client";

import { Smartphone } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  detectHomeScreenEnvironment,
  inAppBrowserName,
  type HomeScreenEnvironment,
} from "./home-screen";

/** Chrome / Edge 在页面可安装时发的事件；TypeScript 的 DOM 类型里还没有它。 */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function readEnvironment(): { env: HomeScreenEnvironment; userAgent: string } {
  const userAgent = navigator.userAgent;
  const standalone =
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return {
    env: detectHomeScreenEnvironment({
      userAgent,
      platform: navigator.platform,
      maxTouchPoints: navigator.maxTouchPoints,
      standalone,
    }),
    userAgent,
  };
}

const STEP_CLASS = "list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--muted-foreground)]";

/**
 * 账号页里的「放到手机桌面」：加到主屏幕后点一下就开，不用每次再找网址。
 * 已经是桌面应用时整块不显示；电脑上只有浏览器自己说「可以安装」时才显示一个按钮。
 */
export function HomeScreenCard() {
  const { t } = useTranslation();
  const [state, setState] = useState<{ env: HomeScreenEnvironment; userAgent: string } | null>(null);
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  // 要读 navigator 和 matchMedia，服务端渲染时没有，挂载后再读。
  useEffect(() => {
    const read = readEnvironment();
    const frame = window.requestAnimationFrame(() => setState(read));
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setPrompt(null);
      setState((previous) => (previous ? { ...previous, env: "installed" } : previous));
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!prompt) return;
    setPrompt(null);
    await prompt.prompt();
    await prompt.userChoice.catch(() => undefined);
  }, [prompt]);

  if (!state || state.env === "installed") return null;
  if (state.env === "desktop" && !prompt) return null;

  const app = inAppBrowserName(state.userAgent);
  return (
    <section
      aria-label={t("Add to home screen")}
      className="dt-detail-in rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-sm"
    >
      <div className="flex items-start gap-3">
        <Smartphone size={18} strokeWidth={1.7} className="mt-0.5 shrink-0 text-[var(--muted-foreground)]" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">{t("Add to home screen")}</h2>
          <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
            {t("Open DeepTutor from an icon on your phone or tablet, like any other app.")}
          </p>

          {prompt ? (
            <button
              type="button"
              onClick={() => void install()}
              className="mt-3 min-h-11 rounded-lg bg-[var(--primary)] px-4 text-sm font-medium sm:[@media(hover:hover)]:min-h-10 text-[var(--primary-foreground)] transition-opacity hover:opacity-90"
            >
              {t("Add to home screen")}
            </button>
          ) : state.env === "in-app-browser" ? (
            <p className="mt-3 text-sm leading-relaxed text-[var(--muted-foreground)]">
              {t("You opened this page inside {{app}}, which cannot add it to the home screen. Tap the \"···\" at the top right, choose \"Open in browser\", then come back to this page and follow the steps.", { app })}
            </p>
          ) : state.env === "ios" ? (
            <ol className={`mt-3 ${STEP_CLASS}`}>
              <li>{t("Tap the Share button in your browser (a square with an arrow pointing up).")}</li>
              <li>{t("Scroll down and tap \"Add to Home Screen\".")}</li>
              <li>{t("Tap \"Add\" at the top right. The icon now sits on your home screen.")}</li>
            </ol>
          ) : (
            <ol className={`mt-3 ${STEP_CLASS}`}>
              <li>{t("Tap the menu button of your browser (usually three dots at the top right).")}</li>
              <li>{t("Choose \"Add to home screen\" (some browsers call it \"Install app\").")}</li>
              <li>{t("Confirm. The icon now sits on your home screen.")}</li>
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}
