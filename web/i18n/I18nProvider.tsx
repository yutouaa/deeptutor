"use client";

import { useEffect, useState } from "react";
import i18n from "i18next";

import {
  configureI18n,
  ensureLanguage,
  normalizeLanguage,
  type AppLanguage,
} from "./core";

// Initialize i18next at module load (before any React render) so that the
// `init()` call — which fires `initialized` / `languageChanged` events that
// trigger setState on subscribed components — never happens during another
// component's render phase. Calling `configureI18n` from the render body would
// produce the React warning:
//   "Cannot update a component (`X`) while rendering a different component
//   (`I18nProvider`)."
configureI18n();

export function I18nProvider({
  language,
  enabled = true,
  children,
}: {
  language: AppLanguage | string;
  enabled?: boolean;
  children: React.ReactNode;
}) {
  const nextLang = normalizeLanguage(language);
  const [readyLanguage, setReadyLanguage] = useState<AppLanguage | null>(() =>
    enabled &&
    i18n.language === nextLang &&
    i18n.hasResourceBundle(nextLang, "app")
      ? nextLang
      : null,
  );

  useEffect(() => {
    let cancelled = false;
    if (!enabled) return () => undefined;
    void ensureLanguage(nextLang).then(async () => {
      if (cancelled) return;
      if (i18n.language !== nextLang) {
        await i18n.changeLanguage(nextLang);
      }
      if (cancelled) return;
      // Keep <html lang="..."> in sync for accessibility & Intl defaults.
      document.documentElement.lang = nextLang;
      setReadyLanguage(nextLang);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, nextLang]);

  if (!enabled || readyLanguage !== nextLang) {
    return (
      // 文案包还在下载时先给一个安静的转圈，不要整屏空白。第一屏的 HTML 里就有它，
      // 不依赖任何脚本和文案；0.4 秒内就绪的快网络上它来不及出现，不会闪一下。
      // （用行内样式：tailwind 的扫描范围不含 i18n/ 目录，类名在这里不一定生成。）
      <div
        aria-busy="true"
        style={{
          display: "flex",
          minHeight: "100dvh",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--background)",
          color: "var(--muted-foreground)",
        }}
      >
        <div style={{ animation: "fade-in 0.35s ease-out 0.4s both" }}>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="24"
            height="24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            className="animate-spin"
          >
            <path d="M21 12a9 9 0 1 1-6.219-8.56" />
          </svg>
        </div>
      </div>
    );
  }
  return children;
}
