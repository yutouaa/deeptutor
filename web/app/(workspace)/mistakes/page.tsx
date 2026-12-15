import { MistakeBook } from "@/features/student-shell/mistakes/MistakeBook";

export default function MistakesPage() {
  return (
    // 外壳（AppShell）把页面放在 overflow-hidden 的盒子里，页面得自己带滚动条：
    // 题一多，手机一屏放不下，没有它后面的题就在屏幕外够不着（和账号页同一个坑）。
    <div className="h-full overflow-y-auto overscroll-contain">
      <MistakeBook />
    </div>
  );
}
