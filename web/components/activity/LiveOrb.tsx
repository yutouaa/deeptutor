"use client";

import { useState } from "react";

import { ActivityOrb } from "./ActivityOrb";

/**
 * 列表行标记里「正在跑」的那一半：跑的时候显示，停了缩小淡出（另一半是各自的静止圆圈）。
 *
 * 外层一直在，淡入淡出靠它。里面的画布等这一行真的跑过一次才挂上：历史里几十上百条
 * 早就结束的对话，每条都挂一张看不见的画布，打开页面时光画它们就要占住手机近一秒。
 */
export function LiveOrb({
  running,
  size,
  speed,
}: {
  running: boolean;
  size: number;
  speed: number;
}) {
  const [hasRun, setHasRun] = useState(running);
  if (running && !hasRun) setHasRun(true);

  return (
    <span
      className={`absolute inset-0 flex items-center justify-center transition-[opacity,transform] duration-300 ease-out ${
        running ? "scale-100 opacity-100" : "scale-[0.45] opacity-0"
      }`}
    >
      {hasRun ? (
        <ActivityOrb state="composing" speed={speed} box={size} tone="live" paused={!running} />
      ) : null}
    </span>
  );
}
