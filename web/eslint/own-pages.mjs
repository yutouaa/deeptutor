/**
 * 哪些界面是本 fork 自己写的（要守「和官方同一个样子」这几条规则），哪些是官方的（跟官方走，不查）。
 * `eslint.config.mjs` 按这里给自己的界面打开 `own-pages/*` 规则；`tests/own-pages-look.spec.ts`
 * 盯着 `features/` 下每个文件夹都在其中一边，新加的文件夹漏了归类会红。
 */

/** 本 fork 自己的功能，都在 `features/` 下。 */
export const OWN_FEATURES = [
  "admin-data",
  "admin-experience",
  "admin-server",
  "admin-signup",
  "admin-users",
  "parent-view",
  "plans",
  "student-shell",
  "wechat",
];

/** 官方的功能：样子以官方为准，合并官方更新时会跟着变，不在这里查。 */
export const OFFICIAL_FEATURES = [
  "calendar",
  "capabilities",
  "chat",
  "co-writer",
  "knowledge",
  "multi-user",
  "notes",
  "runtime-status",
  "settings",
  "tasks",
  "ui-layout",
];

const CODE = "**/*.{ts,tsx}";

export const OWN_PAGES = [
  ...OWN_FEATURES.map((name) => `features/${name}/${CODE}`),
  `app/(admin)/${CODE}`,
  `app/parent/${CODE}`,
  `app/(workspace)/account/${CODE}`,
  `app/(workspace)/mistakes/${CODE}`,
  `components/admin/${CODE}`,
  "components/ui/page-kit.tsx",
];

/**
 * 还没改完、先不查的：用户管理正在另外重做（PR #64），数据总览、学生体验和「服务器」三页（同一批文件）接着就改。
 * 改完一处就从这里拿掉一行，不要往里加新的。
 */
export const NOT_YET = [
  `app/(admin)/admin/users/${CODE}`,
  `features/admin-users/${CODE}`,
  `features/admin-data/${CODE}`,
  `features/admin-experience/${CODE}`,
  `features/admin-server/${CODE}`,
  "components/admin/RangeButtons.tsx",
];

/** 后台页面有多宽由 `AdminShell` 一处定，页面自己不写。 */
export const ADMIN_PAGES = [
  `app/(admin)/${CODE}`,
  `features/admin-*/${CODE}`,
  "features/wechat/AdminWechat.tsx",
  "features/plans/{AdminOps,AdminPlansTabs,PlansWorkspace,PriceForm,PricingWorkspace,SetupChecklist,StudentPlansOverview,UnsellableModels}.tsx",
];
