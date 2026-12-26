import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import {
  createStudent,
  relayCallsWith,
  signInAdminByApi,
  signInByApi,
  solidPng,
  uniqueId,
} from "./helpers";

// 平板：竖着拿和横着拿是两种排版，都用手指。尺寸是 10 寸级 iPad 在浏览器里的可视区。
// 触屏模拟和两个项目自带的不一样，所以只在桌面项目里跑一遍。

const UPRIGHT = { width: 820, height: 1106 };
const SIDEWAYS = { width: 1180, height: 746 };

const composer = (page: Page) => page.locator("textarea[placeholder]").first();
const rail = (page: Page) => page.getByTestId("student-rail");
const button = (page: Page, zh: string, en: string) =>
  page.getByRole("button", { name: new RegExp(`^(${zh}|${en})$`) });

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "尺寸由用例自己定，只跑一遍");
});

test.describe("平板：学生", () => {
  test.use({ viewport: UPRIGHT, hasTouch: true, isMobile: true });

  test("竖着拿时侧栏是窄条，历史记录点开盖在上面，选一条就收；转过来是完整侧栏", async ({ page }) => {
    const student = await createStudent({ passwordChanged: true });
    await signInByApi(page, student);
    await page.goto("/chat");
    await expect(rail(page)).toBeVisible();
    // 正文拿到了侧栏让出来的地方。
    expect((await page.getByRole("main").boundingBox())!.width).toBeGreaterThan(740);

    const token = uniqueId("tablet");
    await composer(page).fill(`${token} 三角形面积怎么算`);
    await button(page, "发送", "Send").tap();
    await expect(page.getByText(new RegExp(`这是模拟老师的回答.*${token}`)).first()).toBeVisible();
    await expect(page).toHaveURL(/\/chat\/[^/]+/);

    // 去错题本，再从历史记录回来。
    await rail(page).getByRole("link", { name: /错题本|Mistake book/ }).tap();
    await expect(page).toHaveURL(/\/mistakes/);
    await rail(page).getByRole("button", { name: /历史|History/ }).tap();
    const history = page.getByRole("region", { name: /历史|History/ });
    await expect(history).toBeInViewport();
    await history.getByRole("button").first().tap();
    await expect(page).toHaveURL(/\/chat\/[^/]+/);
    await expect(history).not.toBeInViewport();
    await expect(page.getByText(token).first()).toBeVisible();

    // 横过来：完整侧栏一直在，没写完的字还在。
    await composer(page).fill("写到一半");
    await page.setViewportSize(SIDEWAYS);
    await expect(rail(page)).toHaveCount(0);
    await expect(history).toBeInViewport();
    await expect(composer(page)).toHaveValue("写到一半");
  });

  test("接着键盘用时，展开和收起侧栏焦点跟着走", async ({ page }) => {
    const student = await createStudent({ passwordChanged: true });
    await signInByApi(page, student);
    await page.goto("/chat");
    const expand = rail(page).getByRole("button", { name: /展开侧边栏|Expand sidebar/ });
    await expect(expand).toBeVisible();
    // 输入框装好时会自己要一次光标，比侧栏晚一两百毫秒：等它要完再按键，不然按到一半焦点被它拿走。
    await expect(composer(page)).toBeFocused();
    await expand.focus();
    await page.keyboard.press("Enter");
    await expect(button(page, "收起侧边栏", "Collapse sidebar")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(expand).toBeFocused();
  });

  test("横着拿也有拍照按钮，照片能到模型", async ({ page }) => {
    await page.setViewportSize(SIDEWAYS);
    const student = await createStudent({ passwordChanged: true });
    await signInByApi(page, student);
    await page.goto("/chat");

    const camera = button(page, "拍照", "Take a photo");
    await expect(camera).toBeVisible();
    // 手指够得着：不小于 44px。
    const box = (await camera.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), camera.tap()]);
    await chooser.setFiles({ name: "homework.png", mimeType: "image/png", buffer: solidPng() });

    const token = uniqueId("tablet-photo");
    await composer(page).fill(`${token} 这道题怎么做`);
    await button(page, "发送", "Send").tap();
    await expect(page.getByTestId("sent-photos")).toBeVisible();
    await expect
      .poll(async () => (await relayCallsWith(token)).some((call) => call.images === 1))
      .toBe(true);
  });
});

test.describe("平板：管理员", () => {
  for (const [name, viewport] of [["竖着", UPRIGHT], ["横着", SIDEWAYS]] as const) {
    test.describe(name, () => {
      test.use({ viewport, hasTouch: true, isMobile: true });

      test(`${name}拿时用户名单不用左右拖，每个操作都看得全、点得到`, async ({ page }) => {
        const student = await createStudent({ passwordChanged: true, grade: 8 });
        await signInAdminByApi(page);
        await page.goto("/admin/users");
        const row = page.getByRole("listitem").filter({ hasText: student.username });
        await expect(row).toBeVisible();
        const hidden = await page.getByRole("main").evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(hidden, "名单比屏幕宽，右边的按钮要拖才看得见").toBeLessThanOrEqual(1);

        // 名字和年级上下挨着：点名字点到的就是名字，不会被年级的点击范围盖住。
        const name = row.getByRole("link", { name: student.username });
        await name.scrollIntoViewIfNeeded();
        expect(
          await name.evaluate((el) => {
            const { left, top, width, height } = el.getBoundingClientRect();
            return document.elementFromPoint(left + width / 2, top + height * 0.75) === el;
          }),
        ).toBe(true);

        // 年级看得见选的是哪个；和「⋯」都够手指点。
        await expect(row.getByText("初二", { exact: true }).first()).toBeVisible();
        const grade = row.getByLabel(`Grade of ${student.username}`);
        const more = row.getByRole("button", { name: `More actions for ${student.username}` });
        for (const target of [grade, more]) {
          const box = (await target.boundingBox())!;
          expect(box.height).toBeGreaterThanOrEqual(44);
          expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        }

        // 手指没有悬停提示：操作收在菜单里，名字写着，整张菜单都在屏幕里。
        await more.tap();
        const menu = page.getByRole("menu");
        await expect(menu.getByRole("menuitem")).toHaveText([
          "Set up a plan",
          "Parent link",
          "Reset password",
          "Disable",
          "Delete",
        ]);
        const panel = (await menu.boundingBox())!;
        expect(panel.y).toBeGreaterThanOrEqual(0);
        expect(panel.y + panel.height).toBeLessThanOrEqual(viewport.height);
        // 整张都露着，不用在菜单里再滚。
        expect(await menu.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
        for (const item of await menu.getByRole("menuitem").all()) {
          expect(await item.evaluate((el: HTMLElement) => el.offsetHeight)).toBeGreaterThanOrEqual(44);
        }
        await menu.getByRole("menuitem", { name: "Disable" }).tap();
        const confirm = page.getByRole("alertdialog").getByRole("button").last();
        await expect(confirm).toBeVisible();
        expect(await confirm.evaluate((el: HTMLElement) => el.offsetHeight)).toBeGreaterThanOrEqual(44);
      });
    });
  }

  test.describe("导航", () => {
    test.use({ viewport: UPRIGHT, hasTouch: true, isMobile: true });

    test("竖着拿时导航在顶部，往下滚也一直在，长页面能滚到底", async ({ page }) => {
      await signInAdminByApi(page);
      await page.goto("/admin/plans");
      const main = page.getByRole("main");
      const nav = page.getByRole("navigation", { name: "Admin navigation" });
      await expect(page.getByRole("button", { name: "New plan template" })).toBeEnabled();
      expect((await main.boundingBox())!.width).toBeGreaterThan(780);

      await main.hover({ position: { x: 200, y: 200 } });
      await page.mouse.wheel(0, 9000);
      await expect(page.getByRole("button", { name: "Review server preview" })).toBeInViewport();
      await expect(nav).toBeInViewport();
    });
  });
});
