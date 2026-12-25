"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { periodFrom } from "./model";

/**
 * 看哪个时间段：记在地址里，点进一位学生再退回来还是刚才那一段。
 * 要用 `<Suspense>` 包着（`useSearchParams`）。
 */
export function usePeriod(): [number, (days: number) => void] {
  const search = useSearchParams();
  const [days, setDays] = useState(() => periodFrom(search.get("days")));
  function choose(next: number) {
    setDays(next);
    const url = new URL(window.location.href);
    url.searchParams.set("days", String(next));
    window.history.replaceState(window.history.state, "", url);
  }
  return [days, choose];
}

/**
 * 读一份按天数算的数据。换时间段或刷新时旧的留着（`loading` 为真时变淡），读失败也不清掉；
 * 慢的旧请求晚到不会盖掉新的。`read` 要是同一个引用。
 */
export function useReport<T>(read: (days: number) => Promise<T>, days: number) {
  const [round, setRound] = useState(0);
  const [state, setState] = useState<{ data: T | null; error: unknown; answered: string }>({
    data: null,
    error: null,
    answered: "",
  });
  const asked = `${days}:${round}`;
  useEffect(() => {
    let current = true;
    read(days).then(
      (data) => {
        if (current) setState({ data, error: null, answered: asked });
      },
      (error: unknown) => {
        if (current) setState((previous) => ({ ...previous, error: error ?? true, answered: asked }));
      },
    );
    return () => {
      current = false;
    };
  }, [read, days, asked]);
  const loading = state.answered !== asked;
  return {
    data: state.data,
    error: loading ? null : state.error,
    loading,
    refresh: () => setRound((value) => value + 1),
  };
}
