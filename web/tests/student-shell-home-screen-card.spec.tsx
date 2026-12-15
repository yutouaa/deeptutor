import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HomeScreenCard } from "@/features/student-shell/HomeScreenCard";

const fill = (key: string, options?: Record<string, string>) =>
  options ? key.replace(/\{\{(\w+)\}\}/g, (_match, name) => options[name] ?? "") : key;

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: fill }),
}));

const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPHONE_WECHAT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.47(0x18002f2f) NetType/WIFI Language/zh_CN";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const DESKTOP_CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function environment(userAgent: string, standalone = false) {
  Object.defineProperty(navigator, "userAgent", { value: userAgent, configurable: true });
  Object.defineProperty(navigator, "platform", { value: "Linux", configurable: true });
  Object.defineProperty(navigator, "maxTouchPoints", { value: 0, configurable: true });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: standalone && query.includes("standalone"),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

async function mount() {
  await act(async () => {
    render(<HomeScreenCard />);
  });
  // The environment is read on the next animation frame.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    window.setTimeout(() => callback(0), 0),
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("HomeScreenCard", () => {
  it("shows the share-sheet steps on an iPhone", async () => {
    environment(IPHONE_SAFARI);
    await mount();
    expect(screen.getByRole("heading", { name: "Add to home screen" })).toBeTruthy();
    expect(screen.getByText(/Tap the Share button/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add to home screen" })).toBeNull();
  });

  it("tells a WeChat user to open the page in a browser first", async () => {
    environment(IPHONE_WECHAT);
    await mount();
    expect(screen.getByText(/inside 微信/)).toBeTruthy();
    expect(screen.queryByText(/Tap the Share button/)).toBeNull();
  });

  it("is gone once the page runs from the home screen", async () => {
    environment(IPHONE_SAFARI, true);
    await mount();
    expect(screen.queryByRole("heading", { name: "Add to home screen" })).toBeNull();
  });

  it("stays hidden on a desktop until the browser offers to install", async () => {
    environment(DESKTOP_CHROME);
    await mount();
    expect(screen.queryByRole("heading", { name: "Add to home screen" })).toBeNull();

    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve({ outcome: "accepted" as const }),
    });
    await act(async () => {
      window.dispatchEvent(event);
    });
    const button = screen.getByRole("button", { name: "Add to home screen" });
    expect(event.defaultPrevented).toBe(true);
    await act(async () => {
      fireEvent.click(button);
    });
    expect(prompt).toHaveBeenCalledTimes(1);
    // The one-shot event is spent: the button goes away.
    expect(screen.queryByRole("button", { name: "Add to home screen" })).toBeNull();
  });

  it("offers the install button on Android when the browser says it can install", async () => {
    environment(ANDROID_CHROME);
    await mount();
    expect(screen.getByText(/Tap the menu button/)).toBeTruthy();
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: vi.fn().mockResolvedValue(undefined),
      userChoice: Promise.resolve({ outcome: "dismissed" as const }),
    });
    await act(async () => {
      window.dispatchEvent(event);
    });
    expect(screen.getByRole("button", { name: "Add to home screen" })).toBeTruthy();
    expect(screen.queryByText(/Tap the menu button/)).toBeNull();
  });
});
