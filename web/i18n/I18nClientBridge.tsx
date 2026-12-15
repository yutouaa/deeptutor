"use client";

import { useAppShell } from "@/context/AppShellContext";
import { hasStoredLanguage, readStoredLanguage } from "@/context/app-shell-storage";
import { ensureLanguage } from "./core";
import { I18nProvider } from "./I18nProvider";

// 浏览器里记着语言的话，文案包现在就开始下载，不必等整棵树水合、再等几轮 effect 之后。
// 慢手机上这一段是白屏的主要来源；下载和脚本的解析、水合并行进行。
if (typeof window !== "undefined" && hasStoredLanguage()) {
  void ensureLanguage(readStoredLanguage()).catch(() => undefined);
}

export function I18nClientBridge({ children }: { children: React.ReactNode }) {
  const { language, languageReady } = useAppShell();

  return (
    <I18nProvider language={language} enabled={languageReady}>
      {children}
    </I18nProvider>
  );
}
