"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getWechatOverview, type WechatOverview } from "@/lib/wechat-api";

/** 有机器人在等对方在微信里做一步时，多久刷新一次（秒级就够，用不着长轮询）。 */
export const REFRESH_WHILE_WAITING_MS = 5000;
/** 从别的标签页或别的应用（比如微信）切回来时，距上次刷新超过这么久才再刷新。 */
export const REFRESH_ON_RETURN_AFTER_MS = 10_000;

/**
 * 学生账号页的微信概览。有机器人处在「等待」（学生机器人等绑定码、家长机器人等同意）
 * 时定时刷新，这样对方在微信里做完那一步，页面自己会变。
 *
 * 页面在后台时不刷新（手机上学生正是切到微信去扫码、发数字，这时轮询只是白耗流量），
 * 切回来的那一刻立刻刷新一次，所以回到页面看到的就是最新的状态。
 */
export function useWechatOverview() {
  const [overview, setOverview] = useState<WechatOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  const loadedAt = useRef(0);

  // 先取数、在回调里设状态：effect 里直接调用的函数不能在第一个 await 之前设状态。
  const reload = useCallback(
    () =>
      getWechatOverview()
        .then((next) => {
          if (!alive.current) return;
          loadedAt.current = Date.now();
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
    const visible = () => document.visibilityState === "visible";
    const timer = waiting
      ? window.setInterval(() => {
          if (visible()) void reload();
        }, REFRESH_WHILE_WAITING_MS)
      : null;
    const onReturn = () => {
      if (visible() && Date.now() - loadedAt.current > REFRESH_ON_RETURN_AFTER_MS) void reload();
    };
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      if (timer !== null) window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [waiting, reload]);

  return { overview, failed, reload };
}
