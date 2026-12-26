import { expect, test } from "./fixtures";
import { chooseRowAction, createStudent, signInAdminByApi, signInByApi, signInByForm, uniqueId } from "./helpers";

// 管理员在后台对学生账号做的事，从浏览器里点一遍。后台界面说的是管理员的语言（全新目录里是英文）。

async function openUsersPage(page: import("@playwright/test").Page) {
  await signInAdminByApi(page);
  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { level: 1, name: "Student users" })).toBeVisible();
}

test.describe("管理员后台：学生账号", () => {
  test("用户页列出学生，重置密码后学生用新密码登录", async ({ page, browser }) => {
    const student = await createStudent({ passwordChanged: true });
    await openUsersPage(page);
    await expect(page.getByText(student.username, { exact: true })).toBeVisible();

    await chooseRowAction(page, student.username, "Reset password");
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
    // 名单按学段分成几片，新学生就在「初中」里。
    const inStage = (stage: string) => page.getByRole("region", { name: stage }).getByText(username, { exact: true });
    await expect(inStage("初中")).toBeVisible();
    // 下拉框先变，保存在后台；等保存完成再刷新，不然刷新会把还在路上的请求截断。
    const saved = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/auth/users/${username}/grade`) &&
        response.request().method() === "PUT",
    );
    await select.selectOption({ label: "高二" });
    expect((await saved).ok()).toBe(true);
    await expect(select).toHaveValue("11");
    await expect(inStage("高中")).toBeVisible();
    await expect(inStage("初中")).toHaveCount(0);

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

  test("停用再启用，名单里跟着变，学生登录也跟着变", async ({ page, browser }) => {
    const student = await createStudent({ passwordChanged: true });
    await openUsersPage(page);
    const row = page.getByRole("listitem").filter({ hasText: student.username });
    await expect(row).not.toContainText("Account disabled");

    await chooseRowAction(page, student.username, "Disable");
    // 停用要确认。
    await page.getByRole("alertdialog").getByRole("button", { name: "Disable account" }).click();
    await expect(row).toContainText("Account disabled");

    const context = await browser.newContext();
    const studentPage = await context.newPage();
    await signInByForm(studentPage, student.username, student.password);
    await expect(studentPage.getByText(/已停用|has been disabled/)).toBeVisible();

    await chooseRowAction(page, student.username, "Enable");
    await expect(row).not.toContainText("Account disabled");

    await signInByForm(studentPage, student.username, student.password);
    await expect(studentPage).toHaveURL(/\/chat/);
    await context.close();
  });
});

test.describe("管理员后台：数据总览", () => {
  test("学生问一题，总览里就有这一次；点名字看到他的调用，表格能导出", async ({ page, browser }) => {
    const student = await createStudent({ passwordChanged: true });
    const context = await browser.newContext();
    const studentPage = await context.newPage();
    await signInByApi(studentPage, student);
    await studentPage.goto("/chat");
    const question = "十八加二十四等于多少";
    await studentPage.locator("textarea[placeholder]").first().fill(question);
    // 点按钮，不按回车：页面还没接管输入框时按下的回车会被吞掉，按钮则等到能点才点。
    await studentPage.getByRole("button", { name: /^(发送|Send)$/ }).click();
    await expect(studentPage).toHaveURL(/\/chat\/.+/);

    await signInAdminByApi(page);
    await page.goto("/admin/data");
    const row = page.getByTestId("data-row").filter({ hasText: student.username });
    // 账本在回答结束时才记完，没到就刷新再看。
    await expect(async () => {
      await page.getByRole("button", { name: "Refresh" }).click();
      await expect(row.getByRole("cell").first()).toContainText("1", { timeout: 2_000 });
    }).toPass({ timeout: 40_000 });
    await context.close();

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export to Excel" }).click();
    expect((await download).suggestedFilename()).toMatch(/^deeptutor-\d{4}-\d\d-\d\d-\d{4}-\d\d-\d\d\.xlsx$/);

    await row.getByRole("link", { name: student.username }).click();
    await expect(page).toHaveURL(/\/admin\/data\/u_/);
    await expect(page.getByRole("heading", { level: 1, name: student.username })).toBeVisible();
    await expect(page.getByRole("table", { name: "Every model call" }).getByText("Mock Flash").first()).toBeVisible();
    // 后台只看得到次数、用量和钱，看不到问了什么。
    await expect(page.getByText(question)).toHaveCount(0);
    await page.getByRole("link", { name: "Data overview" }).last().click();
    await expect(page).toHaveURL(/\/admin\/data(\?|$)/);

    // 换成 30 天，点进学生再后退，还是 30 天；点导航里的「数据总览」回到默认的 7 天。
    const month = page.getByRole("button", { name: "Last 30 days" });
    await month.click();
    await expect(month).toHaveAttribute("aria-pressed", "true");
    // 名字的链接跟着读回来的数据走，30 天的读到了再点。
    const link = row.getByRole("link", { name: student.username });
    await expect(link).toHaveAttribute("href", /days=30/);
    await link.click();
    await expect(page.getByRole("heading", { level: 1, name: student.username })).toBeVisible();
    await expect(month).toHaveAttribute("aria-pressed", "true");
    await page.goBack();
    await expect(row).toBeVisible();
    await expect(month).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("navigation", { name: "Admin navigation" }).getByRole("link", { name: "Data overview" }).click();
    await expect(page.getByRole("button", { name: "Last 7 days" })).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("管理员后台：服务器", () => {
  test("看得到现在的 CPU 和内存，点图能看那一刻，能导出", async ({ page }) => {
    await signInAdminByApi(page);
    await page.goto("/admin");
    await page.getByRole("navigation", { name: "Admin navigation" }).getByRole("link", { name: "Server", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/server(\?|$)/);
    // 后端真的在记：每 10 秒一条，刚起来时等一下第一条。
    const now = page.getByRole("region", { name: "Right now" });
    await expect(async () => {
      await page.getByRole("button", { name: "Refresh" }).click();
      await expect(now.getByText("Backend program")).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 40_000 });
    await expect(now.getByText(/^this app \d/)).toBeVisible();

    // 最右边一格就是刚才：点它，旁边换成那一刻的情况，刷新页面还在。
    await page.getByRole("button", { name: "1 hour" }).click();
    await expect(page.getByRole("button", { name: "1 hour" })).toHaveAttribute("aria-pressed", "true");
    const chart = page.getByTestId("time-picker").first();
    const box = await chart.boundingBox();
    if (!box) throw new Error("图没有画出来");
    await chart.click({ position: { x: box.width - 1, y: box.height / 2 } });
    const then = page.getByRole("region", { name: "What was going on" });
    await expect(then.getByText("Longest backend stall")).toBeVisible();
    await page.reload();
    await expect(then.getByText("Longest backend stall")).toBeVisible();
    await then.getByRole("button", { name: "Close" }).click();
    await expect(now).toBeVisible();

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export to Excel" }).click();
    expect((await download).suggestedFilename()).toMatch(/^deeptutor-server-.+\.xlsx$/);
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
