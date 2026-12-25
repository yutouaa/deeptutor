import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useOnScreenKeyboard } from "@/hooks/useOnScreenKeyboard";

class FakeViewport extends EventTarget {
  width = 820;
  height = 1106;
  scale = 1;
}

let viewport: FakeViewport;
let coarse: boolean;

/** 页面本身有多高：iPad 上键盘出来也不变，安卓上跟着变矮。 */
const setPageHeight = (height: number) =>
  Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: height });

const resize = (width: number, height: number) =>
  act(() => {
    viewport.width = width;
    viewport.height = height;
    viewport.dispatchEvent(new Event("resize"));
  });

beforeEach(() => {
  viewport = new FakeViewport();
  coarse = true;
  setPageHeight(1106);
  vi.stubGlobal("visualViewport", viewport);
  vi.stubGlobal("matchMedia", () => ({ matches: coarse }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document.documentElement, "clientHeight");
});

it("sees the keyboard on an iPad, where the page itself keeps its height", () => {
  const { result } = renderHook(() => useOnScreenKeyboard());
  expect(result.current()).toBe(false);
  resize(820, 720);
  expect(result.current()).toBe(true);
  resize(820, 1106);
  expect(result.current()).toBe(false);
});

it("sees it on Android too, where the page shrinks along with the view", () => {
  const { result } = renderHook(() => useOnScreenKeyboard());
  setPageHeight(720);
  resize(820, 720);
  expect(result.current()).toBe(true);
});

it("does not take the shortcut bar of a real keyboard for a keyboard on screen", () => {
  const { result } = renderHook(() => useOnScreenKeyboard());
  resize(820, 1106 - 69);
  expect(result.current()).toBe(false);
});

it("is not fooled by turning the tablet or by zooming in", () => {
  const { result } = renderHook(() => useOnScreenKeyboard());
  setPageHeight(746);
  resize(1180, 746);
  expect(result.current()).toBe(false);

  viewport.scale = 2;
  resize(590, 373);
  expect(result.current()).toBe(false);
});

it("never says so on a computer, however small the window gets", () => {
  coarse = false;
  const { result } = renderHook(() => useOnScreenKeyboard());
  resize(820, 300);
  expect(result.current()).toBe(false);
});
