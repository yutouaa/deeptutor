/**
 * 「添加到主屏幕」：这台设备现在能怎么装、该给学生看哪一段话。
 *
 * 只看 userAgent 和是否已经是桌面应用，不碰 DOM，能单独测。分成这几种，各给一段不同的话：
 * - installed：已经从桌面图标打开，什么都不用说；
 * - in-app-browser：微信、QQ、支付宝、钉钉等应用里自带的浏览器，它们加不了桌面，要先换到系统浏览器；
 * - ios：iPhone / iPad（含 iPadOS 把自己说成 Mac 的情况），只能手动点「分享 → 添加到主屏幕」；
 * - android：安卓浏览器，能拿到 `beforeinstallprompt` 就给一个按钮，否则教他点菜单；
 * - desktop：电脑。学生版面向手机，电脑上只有浏览器自己弹出安装提示时才显示按钮。
 */
export type HomeScreenEnvironment = "installed" | "in-app-browser" | "ios" | "android" | "desktop";

/** 应用内置浏览器的标记：它们的 UA 里带这些词，而且都不支持「添加到主屏幕」。 */
const IN_APP_BROWSERS =
  /MicroMessenger|\bQQ\/|AlipayClient|DingTalk|Weibo|\bFBAN\b|\bFBAV\b|Instagram|Line\/|NewsArticle|aweme|BytedanceWebview|XiaoHongShu|xhsdiscover/i;

export interface HomeScreenInput {
  userAgent: string;
  /** `navigator.platform`：iPadOS 13 起的 UA 说自己是 Mac，要靠它和触点数认出 iPad。 */
  platform?: string;
  maxTouchPoints?: number;
  /** 已经是从主屏幕打开的：`display-mode: standalone`，或 iOS 的 `navigator.standalone`。 */
  standalone: boolean;
}

export function detectHomeScreenEnvironment(input: HomeScreenInput): HomeScreenEnvironment {
  if (input.standalone) return "installed";
  const ua = input.userAgent || "";
  if (IN_APP_BROWSERS.test(ua)) return "in-app-browser";
  const iPadOs = input.platform === "MacIntel" && (input.maxTouchPoints ?? 0) > 1;
  if (/iPhone|iPad|iPod/i.test(ua) || iPadOs) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

/** 应用内浏览器里点右上角菜单，换成系统浏览器打开：iOS 叫 Safari，安卓叫浏览器。 */
export function inAppBrowserName(userAgent: string): string {
  if (/MicroMessenger/i.test(userAgent)) return "微信";
  if (/AlipayClient/i.test(userAgent)) return "支付宝";
  if (/DingTalk/i.test(userAgent)) return "钉钉";
  if (/\bQQ\//i.test(userAgent)) return "QQ";
  return "这个应用";
}
