import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import {
  adminApi,
  relayCallsWith,
  signInAdminByApi,
  signInByForm,
  uniqueId,
} from "./helpers";

// 学生自助注册，从浏览器里点一遍：管理员在后台建邀请码 → 学生打开链接注册 → 直接进聊天 → 后台看到谁用了。
// 注册方式是整个实例共用的一个开关，这里只用「邀请码」档（用例开头设好，各用例互不影响）；
// 「关闭」「完全开放」两档的行为由后端 pytest 和前端 vitest 守住，不在浏览器里来回切。
// 注册页和后台说公共界面语言（全新目录里是英文），学生进了聊天之后说账号自己的语言（中文）。

const ANSWER = "这是模拟老师的回答";
const STUDENT_PASSWORD = "self-signup-pass-3";

interface PlanTemplate {
  template_id: string;
  version: number;
}

function planTemplate(): PlanTemplate {
  const template = JSON.parse(process.env.E2E_PLAN_TEMPLATE ?? "{}") as Partial<PlanTemplate>;
  expect(template.template_id, "全局准备阶段应该已经建好套餐模板").toBeTruthy();
  return template as PlanTemplate;
}

/** 填好用户名和密码，勾上 AI 须知，提交。邀请码由各用例自己带进来。 */
async function submitSignup(page: Page, username: string, confirm = STUDENT_PASSWORD): Promise<void> {
  await page.locator("#signup-username").fill(username);
  await page.locator("#signup-password").fill(STUDENT_PASSWORD);
  await page.locator("#signup-confirm").fill(confirm);
  await page.getByRole("checkbox").check();
  await page.locator('button[type="submit"]').click();
}

/** 直接调后端做一个码（不走后台界面），给只测注册页的用例用。 */
async function makeCode(options: { maxUses?: number; withPlan?: boolean } = {}): Promise<string> {
  const admin = await adminApi();
  try {
    const template = planTemplate();
    const created = await admin.post("/api/auth/signup/invites", {
      data: {
        label: uniqueId("e2e"),
        max_uses: options.maxUses ?? 1,
        expires_in_days: null,
        plan: options.withPlan === false ? null : template,
      },
    });
    expect(created.status(), `建邀请码：${await created.text()}`).toBe(201);
    return ((await created.json()) as { code: string }).code;
  } finally {
    await admin.dispose();
  }
}

test.beforeAll(async () => {
  const admin = await adminApi();
  try {
    const response = await admin.put("/api/auth/signup/settings", { data: { mode: "invite" } });
    expect(response.status(), `把注册方式设成邀请码：${await response.text()}`).toBe(200);
  } finally {
    await admin.dispose();
  }
});

test.describe("学生自助注册（邀请码）", () => {
  test("后台建码、学生用链接注册、直接进聊天问一题，后台看到用掉了一次", async ({ page, browser }) => {
    const note = uniqueId("班级");

    // 管理员：在后台建一个带 E2E 套餐的码，拿到邀请链接。
    await signInAdminByApi(page);
    await page.goto("/admin/signup");
    await expect(page.getByRole("heading", { name: "Student sign-up" })).toBeVisible();
    await page.getByRole("button", { name: "New invite code" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.locator('select[name="plan"]').selectOption({ label: "E2E 学生套餐" });
    await dialog.locator('input[name="label"]').fill(note);
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    const created = page.getByTestId("created-invite");
    await expect(created).toBeVisible();
    const link = await created.getByLabel("Invite link").inputValue();
    expect(link).toMatch(/\/register\?code=[A-Z0-9-]{14}$/);
    const code = new URL(link).searchParams.get("code")!;
    await dialog.getByRole("button", { name: "Done" }).click();

    // 学生：全新的浏览器，打开链接，码已经填好。
    const context = await browser.newContext();
    const student = await context.newPage();
    const pageErrors: string[] = [];
    student.on("pageerror", (error) => pageErrors.push(error.message));
    const username = uniqueId("self");
    await student.goto(link);
    await expect(student.locator("#signup-code")).toHaveValue(code);
    await submitSignup(student, username);

    // 注册完就是登录状态，直接进学生的聊天页，不用再登录，也不用先改密码。
    await expect(student).toHaveURL(/\/chat/);
    const composer = student.locator("textarea[placeholder]").first();
    await expect(composer).toBeVisible();
    const token = uniqueId("self-q");
    await composer.fill(`${token} 二加三等于几`);
    await student.getByRole("button", { name: /^(发送|Send)$/ }).click();
    // 套餐是邀请码带来的：有套餐才会真的问到模型。
    await expect(student.getByText(new RegExp(`${ANSWER}.*${token}`)).first()).toBeVisible();
    expect((await relayCallsWith(token)).length).toBeGreaterThan(0);

    // 管理员刷新后台：这个码用掉了一次，写着是谁用的，状态变成「用完了」。
    await page.reload();
    const row = page.getByTestId("invite-row").filter({ hasText: code });
    await expect(row).toContainText("Used 1 of 1");
    await expect(row).toContainText("E2E 学生套餐");
    await expect(row).toContainText(username);
    await expect(row).toContainText("Used up");

    // 学生以后用自己设的密码登录（不是管理员给的）。
    const second = await browser.newContext();
    const again = await second.newPage();
    await signInByForm(again, username, STUDENT_PASSWORD);
    await expect(again).toHaveURL(/\/chat/);

    await context.close();
    await second.close();
    expect(pageErrors, "学生页面里不该有未捕获的脚本错误").toEqual([]);
  });

  test("不勾选 AI 须知就不能注册；手机上能滑到最下面的按钮", async ({ browser }) => {
    const context = await browser.newContext();
    const student = await context.newPage();
    let signupCalls = 0;
    student.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/auth/signup") signupCalls += 1;
    });
    await student.goto("/register");
    await student.locator("#signup-code").fill("ABCD-EFGH-JKMN");
    await student.locator("#signup-username").fill(uniqueId("notick"));
    await student.locator("#signup-password").fill(STUDENT_PASSWORD);
    await student.locator("#signup-confirm").fill(STUDENT_PASSWORD);

    await expect(student.getByRole("region", { name: /^(开始之前|Before you start)$/ })).toBeVisible();
    const create = student.locator('button[type="submit"]');
    await expect(create).toBeDisabled();
    await student.locator("#signup-confirm").press("Enter");
    expect(signupCalls).toBe(0);

    // 用滚轮滑，不让 Playwright 替学生把按钮滚进来：html 和 body 都不滚动，要靠页面自己那一层。
    await student.mouse.move(180, 300);
    await student.mouse.wheel(0, 3000);
    await expect(create).toBeInViewport({ ratio: 1 });
    await student.getByRole("checkbox").check();
    await expect(create).toBeEnabled();
    await context.close();
  });

  test("码填错：注册页给出提示，账号没有建出来", async ({ browser }) => {
    const context = await browser.newContext();
    const student = await context.newPage();
    const username = uniqueId("nocode");
    await student.goto("/register");
    await student.locator("#signup-code").fill("ABCD-EFGH-JKMN");
    await submitSignup(student, username);

    await expect(student.locator('form [role="alert"]')).toContainText(/邀请码|invite code/i);
    await expect(student).toHaveURL(/\/register/);

    // 那个用户名没有被建出来：用它登录是 401。
    const attempt = await student.request.post("/api/auth/login", {
      data: { username, password: STUDENT_PASSWORD },
    });
    expect(attempt.status()).toBe(401);
    await context.close();
  });

  test("码只能用一次：第二个人再用就被告知用完了", async ({ browser }) => {
    const code = await makeCode({ maxUses: 1 });

    const first = await browser.newContext();
    const firstPage = await first.newPage();
    await firstPage.goto(`/register?code=${code}`);
    await submitSignup(firstPage, uniqueId("first"));
    await expect(firstPage).toHaveURL(/\/chat/);

    const second = await browser.newContext();
    const secondPage = await second.newPage();
    const latecomer = uniqueId("late");
    await secondPage.goto(`/register?code=${code}`);
    await submitSignup(secondPage, latecomer);
    await expect(secondPage.locator('form [role="alert"]')).toContainText(/用完|used up/i);
    await expect(secondPage).toHaveURL(/\/register/);

    const attempt = await secondPage.request.post("/api/auth/login", {
      data: { username: latecomer, password: STUDENT_PASSWORD },
    });
    expect(attempt.status()).toBe(401);
    await first.close();
    await second.close();
  });

  test("码带的套餐没开出来：先停下来告诉学生，点了才进去", async ({ browser }) => {
    const code = await makeCode({ withPlan: false });
    const context = await browser.newContext();
    const student = await context.newPage();
    // 真的改一次价会让别的用例开不出套餐，所以账号真建、只把回答改成「套餐没开出来」。
    // （地址后面会带 ?dt_workspace=，所以用正则去对。）
    // 守的是这句话停得住：登录和换语言会让注册页重新挂载，它一看已经登录就会跳走。
    await student.route(/\/api\/auth\/signup(?:\?|$)/, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as Record<string, unknown>;
      // 不带原来的响应头：里面的压缩标记和长度对不上改过的内容。登录 cookie 已经进了这个浏览器。
      await route.fulfill({
        status: response.status(),
        json: { ...body, plan_name: "月卡", plan_activated: false },
      });
    });
    await student.goto(`/register?code=${code}`);
    await submitSignup(student, uniqueId("noplan"));

    const enter = student.getByRole("button", { name: /^(知道了，先进去|OK, go in)$/ });
    await expect(enter).toBeVisible();
    await student.waitForTimeout(1500);
    await expect(enter).toBeVisible();
    await expect(student).toHaveURL(/\/register/);
    await enter.click();
    await expect(student).toHaveURL(/\/chat/);
    await context.close();
  });

  test("注册页上两次密码不一致，提示在页面里，不发请求", async ({ browser }) => {
    const code = await makeCode({ withPlan: false });
    const context = await browser.newContext();
    const student = await context.newPage();
    let signupCalls = 0;
    student.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/auth/signup") signupCalls += 1;
    });
    await student.goto(`/register?code=${code}`);
    await submitSignup(student, uniqueId("typo"), "not-the-same-9");
    await expect(student.locator('form [role="alert"]')).toContainText(/不一致|do not match/i);
    expect(signupCalls).toBe(0);
    await context.close();
  });
});
