import assert from "node:assert/strict";
import test from "node:test";
import { detectHomeScreenEnvironment, inAppBrowserName } from "../features/student-shell/home-screen";

const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPHONE_WECHAT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.47(0x18002f2f) NetType/WIFI Language/zh_CN";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const ANDROID_WECHAT =
  "Mozilla/5.0 (Linux; Android 13; V2227A Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/116.0.0.0 Mobile Safari/537.36 XWEB/1160065 MMWEBSDK/20231201 MMWEBID/2062 MicroMessenger/8.0.45.2521(0x28002D3F) WeChat/arm64 Weixin NetType/WIFI Language/zh_CN ABI/arm64";
const ANDROID_QQ =
  "Mozilla/5.0 (Linux; U; Android 13; zh-cn; PGT-AN10 Build/HONORPGT) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/89.0.4389.72 MQQBrowser/13.8 Mobile Safari/537.36 COVC/046711 QQ/8.9.0.5180";
const ANDROID_QQ_BROWSER =
  "Mozilla/5.0 (Linux; U; Android 13; zh-cn; PGT-AN10 Build/HONORPGT) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/89.0.4389.72 MQQBrowser/13.8 Mobile Safari/537.36";
const DESKTOP_CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const IPADOS_AS_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";

test("an app opened from the home screen needs no instructions", () => {
  assert.equal(detectHomeScreenEnvironment({ userAgent: IPHONE_SAFARI, standalone: true }), "installed");
  assert.equal(detectHomeScreenEnvironment({ userAgent: ANDROID_CHROME, standalone: true }), "installed");
});

test("WeChat, QQ and similar in-app browsers are told to switch browsers first", () => {
  assert.equal(detectHomeScreenEnvironment({ userAgent: IPHONE_WECHAT, standalone: false }), "in-app-browser");
  assert.equal(detectHomeScreenEnvironment({ userAgent: ANDROID_WECHAT, standalone: false }), "in-app-browser");
  assert.equal(detectHomeScreenEnvironment({ userAgent: ANDROID_QQ, standalone: false }), "in-app-browser");
  assert.equal(inAppBrowserName(IPHONE_WECHAT), "微信");
  assert.equal(inAppBrowserName(ANDROID_QQ), "QQ");
});

test("the QQ browser itself is a real browser and is not an in-app browser", () => {
  assert.equal(detectHomeScreenEnvironment({ userAgent: ANDROID_QQ_BROWSER, standalone: false }), "android");
});

test("iPhone and iPad get the manual steps, including iPadOS that calls itself a Mac", () => {
  assert.equal(detectHomeScreenEnvironment({ userAgent: IPHONE_SAFARI, standalone: false }), "ios");
  assert.equal(
    detectHomeScreenEnvironment({
      userAgent: IPADOS_AS_MAC,
      platform: "MacIntel",
      maxTouchPoints: 5,
      standalone: false,
    }),
    "ios",
  );
});

test("a real Mac or a PC is a desktop", () => {
  assert.equal(
    detectHomeScreenEnvironment({ userAgent: IPADOS_AS_MAC, platform: "MacIntel", maxTouchPoints: 0, standalone: false }),
    "desktop",
  );
  assert.equal(detectHomeScreenEnvironment({ userAgent: DESKTOP_CHROME, standalone: false }), "desktop");
});

test("Android browsers get the menu steps or the install button", () => {
  assert.equal(detectHomeScreenEnvironment({ userAgent: ANDROID_CHROME, standalone: false }), "android");
});
