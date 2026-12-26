import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";

import { createStudent, relayCallsWith, signInByApi, uniqueId, type Student } from "./helpers";

// 学生的错题本：聊天里把讲解收进来，错题本页里看、标已掌握、再练、删；出题卡片答错的题也在这里。
// 模型是模拟中转站，回答固定以「这是模拟老师的回答」开头。

const ANSWER = "这是模拟老师的回答";

const composer = (page: Page) => page.locator("textarea[placeholder]").first();
const sendButton = (page: Page) => page.getByRole("button", { name: /^(发送|Send)$/ });

async function askOne(page: Page, text: string) {
  await composer(page).fill(text);
  await sendButton(page).click();
  await expect(page.getByText(new RegExp(`${ANSWER}.*${text.split(" ")[0]}`)).first()).toBeVisible();
}

/** 第一个对话的编号：出题卡片写错题要挂在一个真实的对话上。 */
async function firstSessionId(page: Page): Promise<string> {
  const response = await page.request.get("/api/sessions");
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as { sessions?: { session_id?: string; id?: string }[] };
  const first = body.sessions?.[0];
  const id = first?.session_id ?? first?.id;
  expect(id, "有一个对话").toBeTruthy();
  return String(id);
}

/** 做出题卡片提交答错时做的事：往学生自己的错题记录里写一条。 */
async function writeQuizMistake(page: Page, sessionId: string, tag: string) {
  const response = await page.request.post("/api/question-notebook/entries/upsert", {
    data: {
      session_id: sessionId,
      origin_type: "conversation",
      question_id: `quiz-${tag}`,
      question: `${tag} 下面哪个数最大？`,
      question_type: "choice",
      options: { A: "三", B: "五", C: "二", D: "四" },
      correct_answer: "B",
      user_answer: "A",
      explanation: "五比其他三个都大。",
      is_correct: false,
      result: "incorrect",
    },
  });
  expect(response.status()).toBe(200);
}

async function openAsNewStudent(page: Page): Promise<Student> {
  const student = await createStudent({ passwordChanged: true });
  await signInByApi(page, student);
  return student;
}

test.describe("学生错题本", () => {
  test("聊天里收进来，错题本里看得到，标已掌握、再练一道、删除都管用，刷新后不变", async ({ page }) => {
    await openAsNewStudent(page);
    await page.goto("/chat");
    await expect(composer(page)).toBeVisible();
    const token = uniqueId("book");
    await askOne(page, `${token} 这道题怎么做`);

    // 回答下面的书签：点一下收进去，按钮变成「已收进」。
    await page.getByRole("button", { name: /^(收进错题本|Save to your mistake book)$/ }).first().click();
    await expect(
      page.getByRole("button", { name: /^(已收进错题本|Saved to your mistake book)$/ }).first(),
    ).toBeVisible();

    await page.goto("/mistakes");
    const card = page.getByTestId("mistake-card").filter({ hasText: token });
    await expect(card).toBeVisible();
    await expect(card).toContainText("聊天里收进来的");
    // 讲解默认收起，展开后是收进来的那段回答。
    await card.getByText("答案与解析").click();
    await expect(card.getByText(new RegExp(ANSWER))).toBeVisible();
    await expect(page.getByRole("tab", { name: /待复习 1/ })).toBeVisible();

    // 标为已掌握：从待复习挪到已掌握，刷新后还在那边。
    await card.getByRole("button", { name: "标为已掌握" }).click();
    await expect(page.getByTestId("mistakes-empty")).toBeVisible();
    await expect(page.getByRole("tab", { name: /已掌握 1/ })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("tab", { name: /待复习 0/ })).toBeVisible();
    await page.getByRole("tab", { name: /已掌握/ }).click();
    const mastered = page.getByTestId("mistake-card").filter({ hasText: token });
    await expect(mastered).toBeVisible();
    await mastered.getByRole("button", { name: "移回待复习" }).click();
    await page.getByRole("tab", { name: /待复习/ }).click();
    await expect(page.getByTestId("mistake-card").filter({ hasText: token })).toBeVisible();

    // 再练一道：回到聊天页，输入框里是一句话，没有自动发出去。
    const callsBefore = (await relayCallsWith(token)).length;
    await page.getByTestId("mistake-card").filter({ hasText: token }).getByRole("button", { name: "再练一道类似的" }).click();
    await expect(page).toHaveURL(/\/chat(?:\?.*)?$/);
    await expect(composer(page)).toHaveValue(new RegExp(`再出一道类似的题.*${token}`, "s"));
    // 预填的话里带着原题，要是它自己发出去了，模型那边会多出带这个标记的调用。
    await page.waitForTimeout(1_000);
    expect((await relayCallsWith(token)).length).toBe(callsBefore);

    // 删除要确认；先留着，再删。
    await page.goto("/mistakes");
    const again = page.getByTestId("mistake-card").filter({ hasText: token });
    await again.getByRole("button", { name: "删除" }).click();
    const ask = page.getByRole("alertdialog", { name: "删掉这道题？" });
    await ask.getByRole("button", { name: "取消" }).click();
    await expect(again).toBeVisible();
    await again.getByRole("button", { name: "删除" }).click();
    await ask.getByRole("button", { name: "删掉" }).click();
    await expect(page.getByTestId("mistakes-empty")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("mistakes-empty")).toBeVisible();
  });

  test("出题卡片答错的题在这里，选错的选项标出来；另一个学生看不到", async ({ page, browser }) => {
    await openAsNewStudent(page);
    await page.goto("/chat");
    await expect(composer(page)).toBeVisible();
    await askOne(page, `${uniqueId("quizbook")} 先问一句`);
    const sessionId = await firstSessionId(page);
    const tag = uniqueId("tag");
    await writeQuizMistake(page, sessionId, tag);

    await page.goto("/mistakes");
    const card = page.getByTestId("mistake-card").filter({ hasText: tag });
    await expect(card).toBeVisible();
    await expect(card).toContainText("出题练习");
    await expect(card).toContainText("✗ 你的选择");
    await expect(card).toContainText("✓ 正确");

    // 另一个学生的错题本是空的：每个学生一份自己的库。
    const other = await browser.newContext();
    try {
      const otherPage = await other.newPage();
      await signInByApi(otherPage, await createStudent({ passwordChanged: true }));
      await otherPage.goto("/mistakes");
      await expect(otherPage.getByTestId("mistakes-empty")).toBeVisible();
      const listed = await otherPage.request.get("/api/question-notebook/entries");
      expect(((await listed.json()) as { total: number }).total).toBe(0);
    } finally {
      await other.close();
    }
  });

  test("手机一屏放不下时，用滚轮能滚到最后一道题；学生仍然进不了官方错题库的其余接口", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    await openAsNewStudent(page);
    await page.goto("/chat");
    await expect(composer(page)).toBeVisible();
    await askOne(page, `${uniqueId("scrollbook")} 先问一句`);
    const sessionId = await firstSessionId(page);
    const tags = Array.from({ length: 6 }, () => uniqueId("s"));
    for (const tag of tags) await writeQuizMistake(page, sessionId, tag);

    await page.goto("/mistakes");
    const last = page.getByTestId("mistake-card").first();
    await expect(page.getByTestId("mistake-card")).toHaveCount(6);
    const bottomCard = page.getByTestId("mistake-card").nth(5);
    await page.mouse.move(195, 300);
    await page.mouse.wheel(0, 6000);
    await expect
      .poll(async () => {
        const box = await bottomCard.boundingBox();
        return box ? box.y + box.height : Number.POSITIVE_INFINITY;
      })
      .toBeLessThanOrEqual(600);
    await expect(last).toBeAttached();

    // 官方错题库的分类、统计、练习队列仍然是服务器拒绝的。
    for (const path of ["/api/question-notebook/stats", "/api/question-notebook/categories", "/api/question-notebook/practice/queue"]) {
      const response = await page.request.get(path);
      expect(response.status(), path).toBe(403);
    }
  });
});
