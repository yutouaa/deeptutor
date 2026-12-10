import { describe, expect, it } from "vitest";

import { initI18n } from "@/i18n/init";
import { studentInviteMessage, studentInviteTranslator } from "@/features/student-shell/invite";

describe("the invite message against the real catalogs", () => {
  it("reads in Chinese even when the administrator's screen is in English", async () => {
    const i18n = initI18n("en");
    expect(i18n.language).toBe("en");

    const translate = await studentInviteTranslator(i18n);
    const lines = studentInviteMessage(
      { url: "https://study.example.com/login", username: "mia", password: "s3cret-pass" },
      translate,
    ).split("\n");

    expect(lines).toEqual([
      "这是你的 DeepTutor 学习账号。",
      "登录地址：https://study.example.com/login",
      "用户名：mia",
      "初始密码：s3cret-pass",
      "第一次登录时需要先设置一个新密码。",
      "之后拍下题目发过去，就可以开始提问了。",
    ]);
    // Looking the message up must not switch the screen's own language.
    expect(i18n.language).toBe("en");
  });
});
