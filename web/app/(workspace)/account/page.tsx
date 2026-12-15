import { Suspense } from "react";
import { AccountPanel } from "@/features/student-shell/AccountPanel";

export default function AccountPage() {
  return (
    // 外壳（AppShell）把页面放在 overflow-hidden 的盒子里，页面得自己带滚动条：
    // 手机一屏放不下这一页（改密码、须知、退出登录），没有它「开始学习」就在屏幕外够不着。
    <div className="h-full overflow-y-auto overscroll-contain">
      <Suspense>
        <AccountPanel />
      </Suspense>
    </div>
  );
}
