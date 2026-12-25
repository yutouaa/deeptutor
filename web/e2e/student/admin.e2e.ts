import { expect, test } from "./fixtures";
import { chooseRowAction, createStudent, signInAdminByApi, signInByForm, uniqueId } from "./helpers";

// 管理员在后台对学生账号做的事，从浏览器里点一遍。后台界面说的是管理员的语言（全新目录里是英文）。

async function openUsersPage(page: import("@playwright/test").Page) {
  await signInAdminByApi(page);
  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "User Management" })).toBeVisible();
}

test.describe("管理员后台：学生账号", () => {
  test("用户页列出学生，重置密码后学生用新密码登录", async ({ page, browser }) => {
    const student = await createStudent({ passwordChanged: true });
    await openUsersPage(page);
    await expect(page.getByText(student.username, { exact: true })).toBeVisible();

    await chooseRowAction(page, student.username, `Reset password for ${student.username}`, "Reset password");
    const dialog = page.getByRole("dialog");
    const newPassword = "admin-set-pass-7";
    await dialog.locator('input[type="text"]').fill(newPassword);
    await dialog.getByRole("button", { name: "Reset password" }).click();

    // 新密码只在结果里出现这一次，管理员据此转告学生。
    const result = page.getByTestId("password-reset-result");
    await expect(result).toBeVisible();
    await expect(result.getByRole("textbox")).toHaveValue(new RegExp(newPassword));
    // 「完成」在对话框的底栏里，不在结果块里面。
    await dialog.getByRole("button", { name: "Done" }).click();

    // 学生在另一个浏览器里用新密码登录，被要求先改密码。
    const context = await browser.newContext();
    const studentPage = await context.newPage();
    await signInByForm(studentPage, student.username, newPassword);
    await expect(studentPage).toHaveURL(/\/account\?change=1/);
    await context.close();
  });

  test("后台给学生填年级：新建时选，列表里改，学生账号页看到的是同一个", async ({ page, browser }) => {
    await openUsersPage(page);
    const username = uniqueId("grade");

    await page.getByRole("button", { name: /Add user/ }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(/Username/).fill(username);
    await dialog.getByLabel(/Password/).fill("assigned-pass-1");
    await dialog.getByLabel("Grade").selectOption({ label: "初一" });
    await dialog.getByRole("button", { name: "Create" }).click();
    // 建好之后停在给学生的邀请消息上。
    await expect(dialog.getByRole("button", { name: "Done" })).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).click();

    const select = page.getByLabel(`Grade of ${username}`);
    await expect(select).toHaveValue("7");
    // 下拉框先变，保存在后台；等保存完成再刷新，不然刷新会把还在路上的请求截断。
    const saved = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/auth/users/${username}/grade`) &&
        response.request().method() === "PUT",
    );
    await select.selectOption({ label: "高二" });
    expect((await saved).ok()).toBe(true);
    await expect(select).toHaveValue("11");

    // 刷新后还是高二：不是只改了页面上的下拉框。
    await page.reload();
    await expect(page.getByLabel(`Grade of ${username}`)).toHaveValue("11");

    // 学生自己登录，在账号页看到的是同一个年级。
    const context = await browser.newContext();
    const studentPage = await context.newPage();
    await signInByForm(studentPage, username, "assigned-pass-1");
    await expect(studentPage).toHaveURL(/\/account\?change=1/);
    await expect(studentPage.getByLabel("年级")).toHaveValue("11");
    await context.close();
  });

  test("停用再启用，状态列跟着变，学生登录也跟着变", async ({ page, browser }) => {
    const student = await createStudent({ passwordChanged: true });
    await openUsersPage(page);
    const row = page.getByRole("row").filter({ hasText: student.username });
    await expect(row).not.toContainText("Account disabled");

    await chooseRowAction(page, student.username, `Disable ${student.username}`, "Disable");
    // 停用要确认。
    await page.getByRole("alertdialog").getByRole("button", { name: "Disable account" }).click();
    await expect(row).toContainText("Account disabled");

    const context = await browser.newContext();
    const studentPage = await context.newPage();
    await signInByForm(studentPage, student.username, student.password);
    await expect(studentPage.getByText(/已停用|has been disabled/)).toBeVisible();

    await chooseRowAction(page, student.username, `Enable ${student.username}`, "Enable");
    await expect(row).not.toContainText("Account disabled");

    await signInByForm(studentPage, student.username, student.password);
    await expect(studentPage).toHaveURL(/\/chat/);
    await context.close();
  });
});

test.describe("管理员后台：页面", () => {
  test("比屏幕长的页面能滚到底", async ({ page }) => {
    // html 和 body 都不滚，全靠后台外壳里那一层；少了它，页面下半截谁也到不了。
    await signInAdminByApi(page);
    await page.goto("/admin/plans");
    const lastSection = page.getByRole("heading", { name: "Student plan operations" });
    await expect(lastSection).toBeVisible();
    await expect(page.getByRole("button", { name: "New plan template" })).toBeEnabled();
    await expect(lastSection).not.toBeInViewport();

    await page.getByRole("main").hover({ position: { x: 200, y: 200 } });
    await page.mouse.wheel(0, 6000);
    await expect(lastSection).toBeInViewport();
  });
});
