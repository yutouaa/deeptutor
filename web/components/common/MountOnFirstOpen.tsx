"use client";

import { useState, type ReactNode } from "react";

/**
 * 弹层在第一次打开之前不挂载。
 *
 * 用 next/dynamic 把弹层拆成独立文件还不够：只要 `<Picker open={false} />` 一直在树里，
 * 页面一加载就会把它的文件下载、解析一遍，哪怕这个弹层永远没人点开。学生聊天里就有
 * 七八个这样的弹层，合起来上百 KB。这里等到 `open` 第一次为真才挂载，挂上之后一直留着，
 * 所以关闭时的退场动画和之前一样。
 */
export function MountOnFirstOpen({ open, children }: { open: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(open);
  // 渲染期间调整自己的状态是 React 推荐的写法，比 effect 少一次多余的渲染。
  if (open && !opened) setOpened(true);
  return opened ? <>{children}</> : null;
}
