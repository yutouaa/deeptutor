import type { Metadata } from "next";

// 家长页是凭口令打开的公开页：不让搜索引擎收录，也不让地址通过来源页（Referer）传给别的网站。
export const metadata: Metadata = {
  title: "学习情况 · DeepTutor",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ParentLayout({ children }: { children: React.ReactNode }) {
  return (
    // 全站的 html 和 body 都是 overflow-hidden，页面得自己带滚动条：手机一屏放不下时，
    // 没有它下面的额度和说明就在屏幕外够不着（滚轮和滑动都不动，点击却能「碰到」，测试要用滚轮）。
    <div className="h-full overflow-y-auto overscroll-contain bg-[var(--background)] px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-[560px]">{children}</div>
    </div>
  );
}
