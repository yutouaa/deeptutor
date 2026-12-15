import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";

import {
  createStudent,
  relayCallsWith,
  signInByApi,
  solidPng,
  uniqueId,
} from "./helpers";

// 学生聊天的主流程。每个用例新建一个已改过密码、已开通套餐的学生，互不影响；
// 模型是模拟中转站，所以回答固定以「这是模拟老师的回答」开头，并回显问题和图片数。

const ANSWER = "这是模拟老师的回答";

const composer = (page: Page) => page.locator("textarea[placeholder]").first();
const sendButton = (page: Page) => page.getByRole("button", { name: /^(发送|Send)$/ });
const stopButton = (page: Page) => page.getByRole("button", { name: /^(停止生成|Stop generating)$/ });

async function openChat(page: Page) {
  const student = await createStudent({ passwordChanged: true });
  await signInByApi(page, student);
  await page.goto("/chat");
  await expect(composer(page)).toBeVisible();
  return student;
}

async function ask(page: Page, text: string) {
  await composer(page).fill(text);
  await sendButton(page).click();
}

/** 回答气泡：以固定开头加上这次的独特文字，不会和用户自己的气泡或别的回答混在一起。 */
const answerFor = (page: Page, token: string) =>
  page.getByText(new RegExp(`${ANSWER}.*${token}`)).first();

/** 回答那次调用：系统提示以「你是 DeepTutor」开头；起标题的调用同样是流式的，但没有这段提示。 */
const isAnswerCall = (call: { contextText: string }) => call.contextText.includes("你是 DeepTutor");

test.describe("年级进了辅导提示", () => {
  test("管理员建号时填的年级随问题一起到模型；没填年级就没有这一块", async ({ page }) => {
    const withGrade = await createStudent({ passwordChanged: true, grade: 8 });
    await signInByApi(page, withGrade);
    await page.goto("/chat");
    await expect(composer(page)).toBeVisible();
    const token = uniqueId("grade");
    await ask(page, `${token} 这道题怎么做`);
    await expect(answerFor(page, token)).toBeVisible();

    const chat = (await relayCallsWith(token)).filter(isAnswerCall);
    expect(chat.length).toBeGreaterThan(0);
    expect(chat.every((call) => call.contextText.includes("初二"))).toBe(true);
    expect(chat.every((call) => call.contextText.includes("grade_level"))).toBe(true);

    await page.context().clearCookies();
    const without = await createStudent({ passwordChanged: true });
    await signInByApi(page, without);
    await page.goto("/chat");
    await expect(composer(page)).toBeVisible();
    const plain = uniqueId("nograde");
    await ask(page, `${plain} 这道题怎么做`);
    await expect(answerFor(page, plain)).toBeVisible();
    const calls = (await relayCallsWith(plain)).filter(isAnswerCall);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.some((call) => call.contextText.includes("grade_level"))).toBe(false);
  });
});

test.describe("学生聊天", () => {
  test("连问两轮，回答都到，刷新后记录还在", async ({ page }) => {
    await openChat(page);
    const first = uniqueId("q1");
    const second = uniqueId("q2");

    await ask(page, `${first} 一加一等于几`);
    await expect(answerFor(page, first)).toBeVisible();

    await ask(page, `${second} 那二加二呢`);
    await expect(answerFor(page, second)).toBeVisible();
    await expect(answerFor(page, first)).toBeVisible();

    // 模型确实被调用了，而且是流式的：学生看到的是一点点出来的字。
    const calls = await relayCallsWith(first);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.some((call) => call.stream)).toBe(true);

    await page.reload();
    await expect(answerFor(page, first)).toBeVisible();
    await expect(answerFor(page, second)).toBeVisible();
  });

  test("拍的照片会跟着问题一起送到模型", async ({ page }, testInfo) => {
    await openChat(page);
    const token = uniqueId("photo");
    const phone = testInfo.project.name === "phone";

    // 手机上有「拍照」按钮（背后的输入框带 capture，会直接打开相机），电脑上只有「添加图片」。
    // 点真正的按钮、接住它弹出的选文件框，和学生的操作一致。
    const attach = page.getByRole("button", {
      name: phone ? /^(拍照|Take a photo)$/ : /^(添加图片|Add an image)$/,
    });
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), attach.click()]);
    await chooser.setFiles({ name: "homework.png", mimeType: "image/png", buffer: solidPng() });

    await ask(page, `${token} 这道题怎么做`);
    await expect(answerFor(page, token)).toContainText("收到 1 张图片");
    await expect(page.getByTestId("sent-photos")).toBeVisible();

    const calls = await relayCallsWith(token);
    expect(calls.some((call) => call.images === 1)).toBe(true);
  });

  test("回答还没出来时点停止，输入框恢复可用", async ({ page }) => {
    await openChat(page);
    const token = uniqueId("slow");

    // 问题里有「慢」字，模拟中转站会先停 3 秒再回答，正好留出按停止的时间。
    await ask(page, `${token} 慢慢讲`);
    await expect(stopButton(page)).toBeVisible();
    await stopButton(page).click();

    await expect(stopButton(page)).toHaveCount(0);
    await expect(composer(page)).toBeEnabled();
    // 停止之后还能接着问。
    const next = uniqueId("after-stop");
    await ask(page, `${next} 换个问题`);
    await expect(answerFor(page, next)).toBeVisible();
  });

  test("页面放着不动时不会去调与学生无关的接口，也没有 4xx", async ({ page }) => {
    await openChat(page);
    const bad: string[] = [];
    const unrelated: string[] = [];
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (response.status() >= 400) bad.push(`${response.status()} ${url.pathname}`);
      if (/^\/api\/(calendar|task-board|kanban|mastery|learning)/.test(url.pathname)) {
        unrelated.push(url.pathname);
      }
    });
    await page.waitForTimeout(15_000);
    expect(unrelated, "学生页面不该去拉日历、任务板、掌握度").toEqual([]);
    expect(bad, "闲置时不该有任何 4xx/5xx").toEqual([]);
  });

  test("聊天页上有额度卡和 AI 内容提示", async ({ page }) => {
    await openChat(page);
    await expect(page.getByText("E2E 学生套餐")).toBeVisible();
    await expect(page.getByText("额度充足")).toBeVisible();
    await expect(page.getByText(/AI 生成的回答可能有错误/)).toBeVisible();
  });

  test("学生手输其他页面的地址，会被送回聊天页", async ({ page }) => {
    await openChat(page);
    for (const path of ["/co-writer", "/calendar", "/kanban", "/learning", "/partners", "/settings"]) {
      await page.goto(path);
      await expect(page, `${path} 不是学生的页面`).toHaveURL(/\/chat(\/|$|\?)/);
    }
  });
});
