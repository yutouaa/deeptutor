"use client";

import { useEffect, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { ensureLanguage } from "@/i18n/core";

// 一拿到这一页的脚本就去下中文包：等到下面的 effect，得先等页面自己的语言（默认英文）下完。
if (typeof window !== "undefined") void ensureLanguage("zh").catch(() => undefined);

/**
 * 家长页永远是中文：家长的浏览器没存过语言，页面默认是英文，而这一页不登录、也读不到
 * 学生账号里存的语言。所以直接取中文的翻译函数，不去改这台浏览器存的语言。
 * 中文包还没载入时返回 null，页面先显示占位。
 */
export function useChineseT(): TFunction | null {
  const { i18n } = useTranslation();
  const [fixed, setFixed] = useState<TFunction | null>(null);

  useEffect(() => {
    let cancelled = false;
    void ensureLanguage("zh")
      .then(() => {
        if (cancelled) return;
        document.documentElement.lang = "zh";
        setFixed(() => i18n.getFixedT("zh") as TFunction);
      })
      .catch(() => {
        // 中文包载不下来就用页面当前的语言，总比一片空白强。
        if (!cancelled) setFixed(() => i18n.t as TFunction);
      });
    return () => {
      cancelled = true;
    };
  }, [i18n]);

  return fixed;
}
