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

  test("第一个回答刚写完、后台还在起标题，接着问也马上发得出去", async ({ page }) => {
    await openChat(page);
    // 起标题的那次调用带着第一句话，里面有「慢」字，模拟中转站会拖 3 秒：这段时间里接着问。
    const first = uniqueId("naming");
    await ask(page, `${first} 慢慢讲`);
    await expect(answerFor(page, first)).toBeVisible();
    await expect(stopButton(page)).toHaveCount(0);

    const next = uniqueId("follow-up");
    await ask(page, `${next} 换个问题`);
    await expect(answerFor(page, next)).toBeVisible();
    await expect(page.getByText(/^(未发送|Not sent)$/)).toHaveCount(0);
  });

  test("问出第一题之后，问题一直在屏幕上，不会闪没再回来", async ({ page }) => {
    // 第一次提问会把地址从 /chat 换成 /chat/<编号>，那是另一个页面；回答里第一个公式又要临时去下
    // 排版代码。这两处都让整段对话消失过，所以逐帧盯着：出现过之后，哪一帧没有了都算。
    const token = uniqueId("steady");
    await page.addInitScript((mark) => {
      const watch = window as unknown as { __seen: number; __lost: string[] };
      watch.__seen = 0;
      watch.__lost = [];
      const frame = () => {
        const text = document.querySelector("[data-chat-column]")?.textContent ?? "";
        if (text.includes(mark)) watch.__seen += 1;
        else if (watch.__seen) watch.__lost.push(location.pathname);
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }, token);
    await openChat(page);
    await ask(page, `${token} 解方程 $x+1=3$`);
    await expect(page).toHaveURL(/\/chat\/.+/);
    await expect(answerFor(page, token)).toBeVisible();
    await expect(stopButton(page)).toHaveCount(0);

    const { seen, lost } = await page.evaluate(() => {
      const watch = window as unknown as { __seen: number; __lost: string[] };
      return { seen: watch.__seen, lost: watch.__lost };
    });
    expect(seen).toBeGreaterThan(10);
    expect(lost, "问题出现之后又不见了的那些帧").toEqual([]);
  });

  test("回答写完之后，晚到的旧内容还写着「正在回答」，按钮也不会变回「停止」", async ({ page }) => {
    // 问出第一题后换了地址，页面会再读一次这段对话。电脑忙的时候，它读在回答写完之前、到在之后。
    const late = { read: false, status: "", given: false };
    let answered = () => {};
    const finished = new Promise<void>((resolve) => (answered = resolve));
    await page.route(/\/api\/sessions\/[^/?]+(\?.*)?$/, async (route) => {
      if (late.read || route.request().method() !== "GET") return route.continue();
      late.read = true;
      const response = await route.fetch();
      const session = await response.json();
      late.status = session.status;
      await finished;
      await route.fulfill({ response, json: { ...session, active_turns: [] } });
      late.given = true;
    });
    await openChat(page);
    // 「慢」字让模拟中转站拖 3 秒再答：页面一定是在回答写完之前读的。
    const token = uniqueId("late-copy");
    await ask(page, `${token} 第一题慢慢讲`);
    await expect(answerFor(page, token)).toBeVisible();
    expect(late.status).toBe("running");
    await expect(stopButton(page)).toHaveCount(0);

    answered();
    await expect.poll(() => late.given).toBe(true);
    await page.waitForTimeout(1_000);
    await expect(stopButton(page)).toHaveCount(0);
    await expect(answerFor(page, token)).toBeVisible();

    const next = uniqueId("go-on");
    await ask(page, `${next} 接着问`);
    await expect(answerFor(page, next)).toBeVisible();
  });

  test("往上翻之后，「回到最新」把页面带回最后一句", async ({ page }) => {
    await openChat(page);
    let last = "";
    for (let turn = 0; turn < 4; turn += 1) {
      last = uniqueId("scroll");
      await ask(page, `${last} 再讲一遍`);
      await expect(answerFor(page, last)).toBeVisible();
      await expect(stopButton(page)).toHaveCount(0);
    }
    const jump = page.getByRole("button", { name: /^(回到最新|Back to the latest)$/ });
    // 停在最后时它是收着的：看不见，也点不到。
    await expect(jump).toHaveAttribute("inert");

    const transcript = page.locator("[data-chat-scroll-root]");
    await transcript.hover();
    await page.mouse.wheel(0, -4000);
    await expect(answerFor(page, last)).not.toBeInViewport();
    await expect(jump).not.toHaveAttribute("inert");
    await jump.click();
    await expect(answerFor(page, last)).toBeInViewport();
    await expect(jump).toHaveAttribute("inert");
  });

  test("打开一段长的旧对话：停在最后一句，一打开就往上甩、跳到最早的问题，都看不到空着的回答", async ({ page }) => {
    // 前面的回答是打开之后趁空闲一条条画的，还没画到的先空着占位。这里逐帧盯着：空着的那几条
    // 哪一帧都不能露在屏幕上。
    await openChat(page);
    const tokens = Array.from({ length: 6 }, () => uniqueId("long"));
    for (const token of tokens) {
      await ask(page, `${token} 讲讲这道题${"\n再仔细看看题目里给了什么条件".repeat(20)}`);
      await expect(answerFor(page, token)).toBeVisible();
      await expect(stopButton(page)).toHaveCount(0);
    }
    const [first, last] = [tokens[0], tokens.at(-1)!];
    const { pathname } = new URL(page.url());

    const transcript = page.locator("[data-chat-scroll-root]");
    const reads: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === `/api/sessions/${pathname.split("/").at(-1)}`)
        reads.push(request.method());
    });
    /** 从首页点开那段对话；`swipe`：对话一出来就每帧往上滚一截，不等前面的画好。 */
    const open = async (swipe: boolean) => {
      await page.goto("/chat");
      await expect(composer(page)).toBeVisible();
      await page.evaluate((swiping) => {
        const watch = window as unknown as { __late: number; __blank: number };
        watch.__late = 0;
        watch.__blank = 0;
        // 手指甩着滚的时候浏览器不给空闲，趁空闲做的事都要等到各自的时限。
        if (swiping)
          window.requestIdleCallback = (run, options) =>
            window.setTimeout(
              () => run({ didTimeout: true, timeRemaining: () => 0 }),
              options?.timeout ?? 1000,
            );
        const frame = () => {
          const root = document.querySelector("[data-chat-scroll-root]");
          const shown = root?.getBoundingClientRect();
          for (const row of document.querySelectorAll<HTMLElement>("[data-chat-message-id]")) {
            const late = row.hasAttribute("data-chat-row-late");
            if (late) watch.__late += 1;
            if (!late && row.style.getPropertyValue("content-visibility") !== "hidden") continue;
            const { top, bottom } = row.getBoundingClientRect();
            if (shown && bottom > shown.top && top < shown.bottom) watch.__blank += 1;
          }
          if (swiping && root && watch.__late) root.scrollTop -= 300;
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }, swipe);
      const menu = page.getByRole("button", { name: /^(打开导航|Open navigation)$/ });
      if (await menu.isVisible()) await menu.click();
      // 这个学生只有这一段对话。
      await page.getByRole("region", { name: /^(历史记录|History)$/ }).getByText(ANSWER).click();
      await expect(page).toHaveURL(new RegExp(pathname));
    };
    const expectNothingEmpty = async () => {
      await expect(answerFor(page, first)).toBeVisible();
      await expect(page.locator("[data-chat-row-late]")).toHaveCount(0);
      const { late, blank } = await page.evaluate(() => {
        const watch = window as unknown as { __late: number; __blank: number };
        return { late: watch.__late, blank: watch.__blank };
      });
      expect(late, "对话够长，前面的回答确实是后画的").toBeGreaterThan(0);
      expect(blank, "空着的回答露在屏幕上的次数").toBe(0);
    };

    await open(false);
    await expect(answerFor(page, last)).toBeInViewport();
    expect(reads, "点开时提前取的那一份，页面起来后接着用，不再取第二遍").toEqual(["GET"]);
    await transcript.hover();
    for (let step = 0; step < 6; step += 1) await page.mouse.wheel(0, -600);
    await transcript.evaluate((root) => root.scrollTo({ top: 0 }));
    await expectNothingEmpty();

    await open(true);
    await expectNothingEmpty();
  });

  test("删对话先在应用自己的弹窗里问一句，取消就什么都不动", async ({ page }) => {
    await openChat(page);
    const token = uniqueId("del");
    await ask(page, `${token} 一加一`);
    await expect(answerFor(page, token)).toBeVisible();
    await expect(stopButton(page)).toHaveCount(0);

    const askToDelete = async () => {
      await page.getByRole("button", { name: /^(聊天操作|Conversation actions)$/ }).click();
      await page.getByRole("menuitem", { name: /^(删除对话|Delete chat)$/ }).click();
      return page.getByRole("alertdialog");
    };
    await (await askToDelete()).getByRole("button", { name: /^(取消|Cancel)$/ }).click();
    await expect(answerFor(page, token)).toBeVisible();

    await (await askToDelete()).getByRole("button", { name: /^(删除|Delete)$/ }).click();
    await expect(page).toHaveURL(/\/chat(\?|$)/);
    await expect(page.getByText(token)).toHaveCount(0);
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
    await expect(page.getByText(/AI 生成的回答可能有错误/)).toBeVisible();
    // 手机上额度卡在抽屉里，收着的时候看不见，也点不到。
    const menu = page.getByRole("button", { name: /^(打开导航|Open navigation)$/ });
    if (await menu.isVisible()) {
      await expect(page.getByText("E2E 学生套餐")).toBeHidden();
      await menu.click();
    }
    await expect(page.getByText("E2E 学生套餐")).toBeInViewport();
    await expect(page.getByText("额度充足")).toBeInViewport();
  });

  test("学生手输其他页面的地址，会被送回聊天页", async ({ page }) => {
    await openChat(page);
    for (const path of ["/co-writer", "/calendar", "/kanban", "/learning", "/partners", "/settings"]) {
      await page.goto(path);
      await expect(page, `${path} 不是学生的页面`).toHaveURL(/\/chat(\/|$|\?)/);
    }
  });
});
