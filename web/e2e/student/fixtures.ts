import { expect, test as base } from "@playwright/test";

/**
 * 所有用例共用的 test：在 Playwright 自带的 page 上多加一道保险，
 * 页面里出现未捕获的脚本错误（pageerror）就让用例失败。
 * 这类错误用户看不到弹窗，但往往意味着某个组件已经崩了。
 */
export const test = base.extend({
  page: async ({ page }, run) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await run(page);
    expect(errors, "页面里不该有未捕获的脚本错误").toEqual([]);
  },
});

export { expect };
