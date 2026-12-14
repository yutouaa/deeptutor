import dynamic from "next/dynamic";
import type { UiLayoutSlots } from "../types";

/**
 * The UI as it ships on dev, frozen. Every file in this folder is a snapshot;
 * fixes that must reach classic users go into the shared code it renders.
 */
export const classicSlots: UiLayoutSlots = {
  // 页面一律先按 modern 外壳渲染，再换成用户选的版式，所以经典侧栏用不着随首屏下载。
  SidebarShell: dynamic(
    () => import("./ClassicSidebarShell").then((module) => module.ClassicSidebarShell),
    { ssr: false },
  ),
  PageBar: null,
  LearningHome: dynamic(() =>
    import("./ClassicLearningDashboard").then((module) => module.ClassicLearningDashboard),
  ),
};
