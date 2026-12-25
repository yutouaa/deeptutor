import { lazy, type ComponentProps, type ComponentType } from "react";

import type { ChatMessageList as MessageList } from "./ChatMessageList";

type ListModule = { default: ComponentType<ComponentProps<typeof MessageList>> };

let loaded: ListModule | null = null;
let pending: Promise<ListModule> | null = null;

/**
 * Start the transcript chunk. It is only needed once a session has messages,
 * and keeping it out of the initial graph removes ~211 KB raw / 63 KB gzip
 * from the empty `/chat` route.
 */
export function preloadChatMessageList(): Promise<ListModule> {
  if (loaded) return Promise.resolve(loaded);
  pending ??= import("@/features/chat/messages").then(
    (module) => (loaded = { default: module.ChatMessageList }),
    (error: unknown) => {
      // A dropped connection must not make every later attempt fail too.
      pending = null;
      throw error;
    },
  );
  return pending;
}

export function chatMessageListLoaded(): boolean {
  return loaded !== null;
}

/**
 * The lazily loaded message list.
 *
 * 代码已经在内存里时，`lazy` 也会先挂起一次：Promise 总要晚一拍才兑现，而占位
 * 一旦上屏，React 会压住约 300 毫秒才换成真内容，学生看到的就是打开旧对话先白
 * 一下。所以已经加载好时交给它一个当场就兑现的 thenable，第一次渲染直接出内容。
 */
export const LazyChatMessageList = lazy((): Promise<ListModule> => {
  const ready = loaded;
  if (!ready) return preloadChatMessageList();
  return {
    then: (resolve: (value: ListModule) => void) => resolve(ready),
  } as unknown as Promise<ListModule>;
});
