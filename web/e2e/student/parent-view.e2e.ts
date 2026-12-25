import type { Browser, Page } from "@playwright/test";

import { WEB_URL } from "./env";
import { expect, test } from "./fixtures";
import {
  chooseRowAction,
  createStudent,
  relayCallsWith,
  signInAdminByApi,
  signInByApi,
  uniqueId,
  type Student,
} from "./helpers";

// 家长看孩子的使用情况：一个学生账号建号时就有一个家长链接，管理员在用户页复制发给家长，
// 家长不登录打开，只看到次数和额度；换新链接、关闭之后旧地址立刻打不开。
// 学生在账号页看得到「家长链接已开启」。
// 模型是模拟中转站，回答固定以「这是模拟老师的回答」开头。

const ANSWER = "这是模拟老师的回答";

const composer = (page: Page) => page.locator("textarea[placeholder]").first();
const sendButton = (page: Page) => page.getByRole("button", { name: /^(发送|Send)$/ });

/**
 * 问一个问题，等到这一轮在服务端真的开始并答完。只看页面上有没有字不够：回答的字和
 * 学生自己那一条拼在一起也能「匹配」，页面一跳走这一轮还没记进账本。所以以中转站收到
 * 调用为准（调用之前账本已经记下这一问），再等回答的内容出现、发送键回来。
 */
async function ask(page: Page, token: string, question: string) {
  await composer(page).fill(`${token} ${question}`);
  await sendButton(page).click();
  // 上一轮刚答完的一瞬间，服务端还没放开这个对话的轮次，新问题会被拒（页面上出现「重新发送」）。
  // 学生遇到时就是点一下「重新发送」，这里照做。
  await expect
    .poll(
      async () => {
        const resend = page.getByRole("button", { name: "重新发送" });
        if (await resend.isVisible()) await resend.click();
        return (await relayCallsWith(token)).length;
      },
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0);
  await expect(page.getByText(new RegExp(`${ANSWER}[^「]*「[^」]*${token}`)).first()).toBeVisible();
  await expect(sendButton(page)).toBeVisible();
}

/** 管理员在用户页打开这个学生的家长链接弹窗。 */
async function openParentDialog(page: Page, student: Student) {
  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "User Management" })).toBeVisible();
  await chooseRowAction(page, student.username, `Parent link of ${student.username}`, "Parent link");
  return page.getByRole("dialog");
}

/** 弹窗里「发给家长的那段话」里的完整地址。 */
async function linkIn(dialog: ReturnType<Page["getByRole"]>): Promise<string> {
  const message = dialog.getByLabel("Message to send");
  // 那段话固定用中文，管理员界面是英文时中文文案要另外加载，刚打开的一瞬间框是空的。
  await expect(message).toHaveValue(/\/parent\//);
  const text = await message.inputValue();
  const match = /(https?:\/\/\S+\/parent\/\S+)/.exec(text);
  expect(match, "那段话里有链接").not.toBeNull();
  return match![1];
}

/** 一个什么登录都没有的浏览器环境：家长的手机。 */
async function parentPhone(browser: Browser, like: Page) {
  const context = await browser.newContext({
    baseURL: WEB_URL,
    viewport: like.viewportSize() ?? { width: 390, height: 844 },
  });
  return { context, page: await context.newPage() };
}

test.describe("家长查看链接", () => {
  test("建号就有链接，家长不登录就能看到次数和额度，换新链接和关闭后旧地址打不开", async ({
    page,
    browser,
  }) => {
    const student = await createStudent({ passwordChanged: true, grade: 8 });

    // 学生问两个问题，账本里记下两次。
    await signInByApi(page, student);
    await page.goto("/chat");
    await expect(composer(page)).toBeVisible();
    // 每个问题自己的记号：等回答时靠它认出是哪一个，不会拿第一个的回答当第二个的。
    const secret = uniqueId("secret");
    await ask(page, `${secret}a`, "第一题怎么做");
    await ask(page, `${secret}b`, "第二题怎么做");

    // 建号时链接就做好了：学生账号页一开始就有那段提示，用不着管理员先点生成。
    await page.goto("/account");
    await expect(page.locator("#student-grade")).toBeVisible();
    await expect(page.getByTestId("parent-link-notice")).toBeVisible();

    // 管理员打开弹窗，现成的链接和要发给家长的话都在。
    const adminContext = await browser.newContext({ baseURL: WEB_URL });
    const adminPage = await adminContext.newPage();
    await signInAdminByApi(adminPage);
    const dialog = await openParentDialog(adminPage, student);
    await expect(dialog.getByRole("button", { name: "Create parent link" })).toHaveCount(0);
    const firstLink = await linkIn(dialog);
    expect(firstLink).toContain("/parent/");

    // 家长在自己的手机上打开：没有任何登录，也不会被带去登录页。
    const parent = await parentPhone(browser, page);
    await parent.page.goto(firstLink);
    await expect(parent.page).toHaveURL(/\/parent\//);
    await expect(
      parent.page.getByRole("heading", { name: `${student.username} 的学习情况` }),
    ).toBeVisible();
    await expect(parent.page.getByText("初二")).toBeVisible();
    await expect(parent.page.getByText("1 天 · 2 次").first()).toBeVisible();
    await expect(parent.page.getByText(/今天 \d{2}:\d{2}/)).toBeVisible();
    const bars = parent.page.getByTestId("parent-bar");
    await expect(bars).toHaveCount(14);
    await expect(parent.page.locator('[data-testid="parent-bar"][data-questions="2"]')).toHaveCount(1);
    await expect(parent.page.getByText("额度", { exact: true }).first()).toBeVisible();

    // 做题情况：两个问题都是「问答」，没做练习题，也没看完整解答。
    await expect(parent.page.getByText("做题情况")).toBeVisible();
    await expect(parent.page.getByText("独立做对")).toBeVisible();
    await expect(parent.page.getByText("0 次", { exact: true })).toBeVisible();

    // 家长看不到问了什么，也看不到回答。
    const text = (await parent.page.locator("body").innerText()) ?? "";
    expect(text).not.toContain(secret);
    expect(text).not.toContain(ANSWER);
    await expect(parent.page.getByText("看不到聊天内容和照片")).toBeVisible();

    // 学生在账号页知道有人看。
    await page.reload();
    await expect(page.getByTestId("parent-link-notice")).toBeVisible();
    await expect(page.getByTestId("parent-link-notice")).toContainText("看不到你的聊天内容和照片");

    // 重新生成：先问，确认后旧链接作废、新链接可用。
    await dialog.getByRole("button", { name: "Make a new link" }).click();
    await expect(dialog.getByText("Make a new link? The old one stops working at once.")).toBeVisible();
    await dialog.getByRole("button", { name: "Make a new link" }).first().click();
    await expect
      .poll(async () => (await dialog.getByLabel("Message to send").inputValue()).includes(firstLink))
      .toBe(false);
    const secondLink = await linkIn(dialog);
    expect(secondLink).not.toBe(firstLink);

    await parent.page.reload();
    await expect(parent.page.getByText("这个链接已经失效")).toBeVisible();
    await parent.page.goto(secondLink);
    await expect(
      parent.page.getByRole("heading", { name: `${student.username} 的学习情况` }),
    ).toBeVisible();

    // 关闭：也先问；之后新链接同样打不开，学生账号页的提示也没了。
    await dialog.getByRole("button", { name: "Turn off" }).click();
    await expect(
      dialog.getByText("Turn off the link? The parent will no longer be able to open it."),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Turn off" }).first().click();
    await expect(dialog.getByRole("button", { name: "Create parent link" })).toBeVisible();

    await parent.page.reload();
    await expect(parent.page.getByText("这个链接已经失效")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("parent-link-notice")).toHaveCount(0);

    // 关掉之后管理员还能再生成一个。
    await dialog.getByRole("button", { name: "Create parent link" }).click();
    const thirdLink = await linkIn(dialog);
    expect(thirdLink).not.toBe(firstLink);
    expect(thirdLink).not.toBe(secondLink);
    await parent.page.goto(thirdLink);
    await expect(
      parent.page.getByRole("heading", { name: `${student.username} 的学习情况` }),
    ).toBeVisible();

    await parent.context.close();
    await adminContext.close();
  });

  test("口令不对的地址和被关闭的一样，只说链接失效，不泄露账号存不存在", async ({ browser, page }) => {
    const parent = await parentPhone(browser, page);
    await parent.page.goto("/parent/00000000000000000000000000000000-000000000000-AAAAAAAAAAAAAAAAAAAAAA");
    await expect(parent.page.getByText("这个链接已经失效")).toBeVisible();
    await expect(parent.page).toHaveURL(/\/parent\//);
    const api = await parent.page.request.get("/api/parent-view/not-a-token");
    expect(api.status()).toBe(404);
    expect(api.headers()["cache-control"]).toBe("no-store");
    expect(api.headers()["x-robots-tag"]).toContain("noindex");
    await parent.context.close();
  });

  test("手机上这一页能滚到底（滚轮，不是点击）", async ({ browser, page }) => {
    const student = await createStudent({ passwordChanged: true });
    const adminContext = await browser.newContext({ baseURL: WEB_URL });
    const adminPage = await adminContext.newPage();
    await signInAdminByApi(adminPage);
    const dialog = await openParentDialog(adminPage, student);
    const link = await linkIn(dialog);

    const context = await browser.newContext({ baseURL: WEB_URL, viewport: { width: 390, height: 600 } });
    const small = await context.newPage();
    await small.goto(link);
    await expect(small.getByRole("heading", { name: `${student.username} 的学习情况` })).toBeVisible();
    const note = small.getByText("看不到聊天内容和照片");
    await small.mouse.move(195, 300);
    await small.mouse.wheel(0, 3000);
    await expect
      .poll(async () => (await note.boundingBox())?.y ?? Number.POSITIVE_INFINITY)
      .toBeLessThan(600);
    void page;

    await context.close();
    await adminContext.close();
  });
});
