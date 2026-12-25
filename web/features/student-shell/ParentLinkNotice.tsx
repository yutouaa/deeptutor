"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { getOwnParentLinkActive } from "@/lib/profile-api";

/**
 * 管理员给这个学生开了家长链接时，账号页上说一声：家长能看到什么、看不到什么。
 * 没开、读不到都不显示：这是知情，不是功能，读不到时不该吓学生一跳。
 *
 * `onSettled`：开没开已经知道了（或读不到），账号页等它，好把几张卡片一起放出来。要传稳定的函数。
 */
export function ParentLinkNotice({ onSettled }: { onSettled?: () => void } = {}) {
  const { t } = useTranslation();
  const [active, setActive] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getOwnParentLinkActive()
      .then((value) => {
        if (!cancelled) setActive(value);
      })
      .catch(() => {
        if (!cancelled) setActive(false);
      })
      .finally(() => {
        if (!cancelled) onSettled?.();
      });
    return () => {
      cancelled = true;
    };
  }, [onSettled]);

  if (!active) return null;
  return (
    <section
      data-testid="parent-link-notice"
      className="dt-detail-in rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-sm"
    >
      <h2 className="text-sm font-semibold text-[var(--foreground)]">{t("Parent link")}</h2>
      <p className="mt-0.5 text-sm leading-relaxed text-[var(--muted-foreground)]">
        {t(
          "A parent link is switched on. A parent who has it can see how many questions you ask each day, how many practice questions you got right on the first try, how often you opened a full solution and how much quota is used. They cannot see your chats or photos.",
        )}
      </p>
    </section>
  );
}
