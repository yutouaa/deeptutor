"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getWechatOverview, type WechatOverview } from "@/lib/wechat-api";

/** 有机器人在等对方在微信里做一步时，多久刷新一次（秒级就够，用不着长轮询）。 */
export const REFRESH_WHILE_WAITING_MS = 5000;

/**
 * 学生账号页的微信概览。有机器人处在「等待」（学生机器人等绑定码、家长机器人等同意）
 * 时定时刷新，这样对方在微信里做完那一步，页面自己会变。
 */
export function useWechatOverview() {
  const [overview, setOverview] = useState<WechatOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);

  // 先取数、在回调里设状态：effect 里直接调用的函数不能在第一个 await 之前设状态。
  const reload = useCallback(
    () =>
      getWechatOverview()
        .then((next) => {
          if (!alive.current) return;
          setOverview(next);
          setFailed(false);
        })
        .catch(() => {
          if (alive.current) setFailed(true);
        }),
    [],
  );

  useEffect(() => {
    alive.current = true;
    void reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  const waiting = overview?.bots.some((bot) => bot.state === "pending") ?? false;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => void reload(), REFRESH_WHILE_WAITING_MS);
    return () => window.clearInterval(timer);
  }, [waiting, reload]);

  return { overview, failed, reload };
}
