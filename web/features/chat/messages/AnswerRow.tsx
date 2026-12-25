"use client";

import {
  isValidElement,
  memo,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
} from "react";

import { LATE_ROW, type TrackRow } from "./useOffscreenRows";

/** 两次给的内容是不是一样：元素和数组逐层比下去，其余的只认同一个引用。 */
function same(before: unknown, after: unknown): boolean {
  if (Object.is(before, after)) return true;
  if (Array.isArray(before) && Array.isArray(after))
    return before.length === after.length && before.every((item, at) => same(item, after[at]));
  return (
    isValidElement<object>(before) &&
    isValidElement<object>(after) &&
    before.type === after.type &&
    before.key === after.key &&
    sameProps(before.props, after.props)
  );
}

function sameProps(before: object, after: object): boolean {
  const names = Object.keys(before);
  return (
    names.length === Object.keys(after).length &&
    names.every((name) => name in after && same(Reflect.get(before, name), Reflect.get(after, name)))
  );
}

/**
 * 消息列表里的一条回答。
 *
 * 正在出字时整个列表每来一段都重跑一遍，写完的回答给进来的内容和上次一样，就到这里为止，不往
 * 里面重画。所以传给每条回答的函数要保持同一个引用，当场写的箭头函数会让这一条每次都重画。
 *
 * `lateHeight` 是打开旧对话时还没轮到画的意思：外层元素照常在（跳转、选中都找得到它），里面
 * 先空着，等 `useOffscreenRows` 叫它再画。只看第一次渲染时的值；画过之后就是普通的一行。
 */
export const AnswerRow = memo(function AnswerRow({
  track,
  lateHeight,
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  track: TrackRow | undefined;
  lateHeight: number | undefined;
  "data-chat-message-id"?: string | number;
  "data-chat-message-role"?: string;
}) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const [drawn, setDrawn] = useState(lateHeight === undefined);
  // 后面的几轮被删掉，它成了最后一条：没有人会再来叫它画了。
  if (!track && !drawn) setDrawn(true);

  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      elementRef.current = element;
      return element ? track?.add(element, () => setDrawn(true)) : undefined;
    },
    [track],
  );

  useLayoutEffect(() => {
    if (drawn && elementRef.current) track?.drawn(elementRef.current);
  }, [drawn, track]);

  return (
    <div {...rest} {...(drawn ? null : { [LATE_ROW]: lateHeight })} ref={attach}>
      {drawn ? children : null}
    </div>
  );
}, sameProps);
