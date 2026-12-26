"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { periodFrom } from "./model";

/**
 * 看哪个时间段：只记在地址里，点进一位学生再退回来、刷新，都还是刚才那一段；
 * 点导航里的「数据总览」回到默认的。改地址用 `replaceState`，Next 会让 `useSearchParams` 跟着变。
 * 要用 `<Suspense>` 包着（`useSearchParams`）。
 */
export function usePeriod(): [number, (days: number) => void] {
  const days = periodFrom(useSearchParams().get("days"));
  function choose(next: number) {
    const url = new URL(window.location.href);
    url.searchParams.set("days", String(next));
    window.history.replaceState(null, "", url);
  }
  return [days, choose];
}

/**
 * 读一份数据，`key` 是看哪一份（哪几天、翻到第几条）。换一份或刷新时旧的留着（`loading` 为真时变淡），
 * 读失败也不清掉；慢的旧请求晚到不会盖掉新的。`read` 要是同一个引用。
 * 给了 `everyMs` 就隔这么久悄悄重读一次，页面不变淡；切到别的标签页时不读，上一次还没读完也不读
 * （服务器慢的时候一次比一次晚，每次都重来就永远读不出来）。
 */
export function useReport<T, K extends string | number>(read: (key: K) => Promise<T>, key: K, everyMs = 0) {
  const [round, setRound] = useState(0);
  const [tick, setTick] = useState(0);
  const [state, setState] = useState<{ data: T | null; error: unknown; answered: string }>({
    data: null,
    error: null,
    answered: "",
  });
  const reading = useRef(false);
  const asked = `${key}:${round}`;
  useEffect(() => {
    if (!everyMs) return;
    const timer = setInterval(() => {
      if (!document.hidden && !reading.current) setTick((value) => value + 1);
    }, everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  useEffect(() => {
    let current = true;
    reading.current = true;
    read(key)
      .then(
        (data) => {
          if (current) setState({ data, error: null, answered: asked });
        },
        (error: unknown) => {
          if (current) setState((previous) => ({ ...previous, error: error ?? true, answered: asked }));
        },
      )
      .finally(() => {
        if (current) reading.current = false;
      });
    return () => {
      current = false;
    };
  }, [read, key, asked, tick]);
  const loading = state.answered !== asked;
  return {
    data: state.data,
    error: loading ? null : state.error,
    loading,
    refresh: () => setRound((value) => value + 1),
  };
}
