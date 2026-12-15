import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import {
  adminApi,
  createStudent,
  signInByApi,
  signInByForm,
  type Student,
} from "./helpers";
import { OWN_PASSWORD } from "./env";

// 学生账号的生命周期：第一次登录、改密码、管理员重置、停用与启用、登录次数限制、退出。
// 这些是「账号被管理员动过之后，学生的浏览器是不是马上跟着变」的检查，
// 后端的单元测试只能证明接口，证明不了浏览器里看到的东西。
//
// 登录页说的是公共界面语言（全新的目录里是英文），学生登录后的页面说学生自己的语言（中文），
// 所以登录页上的提示两种语言都认。

const LOGIN_FAILED = /登录失败|Login failed/;
const DISABLED = /已停用|has been disabled/;
const TOO_MANY = /登录失败次数过多|Too many failed sign-in attempts/;

const composer = (page: Page) => page.locator("textarea[placeholder]").first();

async function adminPut(path: string, data: Record<string, unknown>) {
  const admin = await adminApi();
  try {
    const response = await admin.put(path, { data });
    expect(response.status(), `${path}：${await response.text()}`).toBe(200);
  } finally {
    await admin.dispose();
  }
}

const resetPassword = (student: Student, newPassword: string) =>
  adminPut(`/api/auth/users/${student.username}/password`, { new_password: newPassword });
const setDisabled = (student: Student, disabled: boolean) =>
  adminPut(`/api/auth/users/${student.username}/disabled`, { disabled });

test.describe("学生账号", () => {
  test("第一次登录：先改自己的密码并确认 AI 提示，才进得了聊天，改完刷新仍是登录状态", async ({ page }) => {
    const student = await createStudent();
    await signInByForm(page, student.username, student.password);
    await expect(page).toHaveURL(/\/account\?change=1/);
    await expect(page.getByText(/管理员分配的初始密码|password an administrator gave you/)).toBeVisible();

    const start = page.getByRole("button", { name: /^(开始学习|Start learning)$/ });
    await expect(start).toBeDisabled();

    // 密码没改之前，手输聊天页的地址也会被送回来。
    await page.goto("/chat");
    await expect(page).toHaveURL(/\/account/);

    await page.getByLabel(/^(当前密码|Current password)$/).fill(student.password);
    await page.getByLabel(/^(新密码|New password)$/).fill(OWN_PASSWORD);
    await page.getByLabel(/^(确认新密码|Confirm new password)$/).fill(OWN_PASSWORD);
    await page.getByRole("button", { name: /^(更新密码|Update password)$/ }).click();
    await expect(page.getByText(/密码已更新|Password updated/)).toBeVisible();

    // 改完密码还要勾选 AI 内容提示，才能点开始学习。
    await expect(start).toBeDisabled();
    await page.getByRole("checkbox").check();
    await expect(start).toBeEnabled();
    await start.click();
    await expect(page).toHaveURL(/\/chat/);
    await expect(composer(page)).toBeVisible();

    // 改密码会让旧登录失效，浏览器却没有被踢出去：刷新仍在聊天页。
    await page.reload();
    await expect(page).toHaveURL(/\/chat/);
    await expect(composer(page)).toBeVisible();
  });

  test("手机一屏放不下「我的账号」：用滚轮（和手指同一条路）能滚到「退出登录」", async ({ page }) => {
    // Playwright 的 click 会自己把藏在 overflow-hidden 里的按钮「滚」出来，点得到不等于手指够得着，
    // 所以这里用滚轮。页面外壳不带滚动条时，滚轮什么也滚不动，「开始学习」永远在屏幕外。
    await page.setViewportSize({ width: 390, height: 600 });
    const student = await createStudent();
    await signInByForm(page, student.username, student.password);
    await expect(page).toHaveURL(/\/account\?change=1/);

    const signOut = page.getByRole("main").getByRole("button", { name: /^(退出登录|Sign out)$/ });
    await expect(signOut).toBeVisible();
    await page.mouse.move(195, 300);
    await page.mouse.wheel(0, 3000);
    await expect
      .poll(async () => {
        const box = await signOut.boundingBox();
        return box ? box.y + box.height : Number.POSITIVE_INFINITY;
      })
      .toBeLessThanOrEqual(600);
  });

  test("添加到主屏幕：没登录也读得到清单和图标，手机上的账号页有加到桌面的说明", async ({ page, playwright, baseURL }) => {
    // 浏览器取清单默认不带 cookie：被登录拦截会拿到登录页的 HTML，手机上加到桌面就没有名字和图标。
    const anonymous = await playwright.request.newContext({ baseURL });
    try {
      const response = await anonymous.get("/manifest.webmanifest", { maxRedirects: 0 });
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toContain("json");
      const manifest = await response.json();
      expect(manifest.display).toBe("standalone");
      expect(manifest.start_url).toBe("/");
      expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
      for (const icon of manifest.icons as { src: string }[]) {
        const image = await anonymous.get(icon.src, { maxRedirects: 0 });
        expect(image.status(), icon.src).toBe(200);
        expect(image.headers()["content-type"]).toContain("image/png");
      }
    } finally {
      await anonymous.dispose();
    }

    const student = await createStudent({ passwordChanged: true });
    await signInByApi(page, student);
    await page.goto("/account");
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");

    // 手机（Android 的 UA）上有这张卡；电脑上只有浏览器自己说「能安装」时才有，不断言它。
    if (test.info().project.name === "phone") {
      await expect(page.getByRole("heading", { name: "添加到主屏幕" })).toBeVisible();
      await expect(page.getByText(/点浏览器的菜单按钮|添加到主屏幕/).first()).toBeVisible();
    }
  });

  test("账号页选年级：选了就存，刷新还在；后台看得到，管理员改了学生刷新也跟着变", async ({ page }) => {
    const student = await createStudent({ passwordChanged: true, grade: 5 });
    await signInByApi(page, student);
    await page.goto("/account");
    const select = page.getByLabel("年级");
    await expect(select).toHaveValue("5");

    await select.selectOption({ label: "初二" });
    await expect(page.getByText("已保存")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("年级")).toHaveValue("8");

    // 管理员改成高一，学生刷新后看到的就是高一。
    await adminPut(`/api/auth/users/${student.username}/grade`, { grade: 10 });
    await page.reload();
    await expect(page.getByLabel("年级")).toHaveValue("10");

    // 选回「没选」也存得下。
    await page.getByLabel("年级").selectOption({ label: "没选" });
    await expect(page.getByText("已保存")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("年级")).toHaveValue("");
  });

  test("密码输错留在登录页并提示失败", async ({ page }) => {
    const student = await createStudent({ passwordChanged: true });
    await signInByForm(page, student.username, "definitely-wrong-1");
    await expect(page.getByText(LOGIN_FAILED)).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("管理员重置密码：学生手里的旧登录立刻失效，旧密码不能再用，新密码进来后要先再改一次", async ({ page }) => {
    const student = await createStudent({ passwordChanged: true });
    await signInByApi(page, student);
    await page.goto("/chat");
    await expect(composer(page)).toBeVisible();

    const temporary = "reset-pass-9";
    await resetPassword(student, temporary);

    await page.reload();
    await expect(page).toHaveURL(/\/login/);

    await signInByForm(page, student.username, student.password);
    await expect(page.getByText(LOGIN_FAILED)).toBeVisible();

    await signInByForm(page, student.username, temporary);
    await expect(page).toHaveURL(/\/account\?change=1/);
  });

  test("管理员停用账号：登录页说明已停用，启用之后又能进聊天", async ({ page }) => {
    const student = await createStudent({ passwordChanged: true });
    await setDisabled(student, true);

    await signInByForm(page, student.username, student.password);
    await expect(page.getByText(DISABLED)).toBeVisible();
    await expect(page).toHaveURL(/\/login/);

    await setDisabled(student, false);
    await signInByForm(page, student.username, student.password);
    await expect(page).toHaveURL(/\/chat/);
    await expect(composer(page)).toBeVisible();
  });

  test("已经登录的学生被停用后，刷新就被请出去", async ({ page }) => {
    const student = await createStudent({ passwordChanged: true });
    await signInByApi(page, student);
    await page.goto("/chat");
    await expect(composer(page)).toBeVisible();

    await setDisabled(student, true);
    await page.reload();
    await expect(page).toHaveURL(/\/login/);
  });

  test("连续输错密码会被暂时锁住，提示还要等几分钟", async ({ page }) => {
    const student = await createStudent({ passwordChanged: true });
    // 每次错误都由服务端计数；超过上限后连正确的密码也要等。
    for (let attempt = 0; attempt < 9; attempt += 1) {
      await page.request.post("/api/auth/login", {
        data: { username: student.username, password: `wrong-password-${attempt}` },
      });
    }
    await signInByForm(page, student.username, student.password);
    await expect(page.getByText(TOO_MANY)).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("退出登录后回到登录页，再打开聊天页还是登录页", async ({ page }) => {
    const student = await createStudent({ passwordChanged: true });
    await signInByApi(page, student);
    await page.goto("/account");
    // 侧边栏和页面里各有一个退出按钮，点页面里的。
    await page.getByRole("main").getByRole("button", { name: /^(退出登录|Sign out)$/ }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/chat");
    await expect(page).toHaveURL(/\/login/);
  });
});
