import type { TFunction } from "i18next";

/** 家长链接的完整地址：管理员此刻浏览器所在的站点 + 后端给的站内路径。 */
export function parentLinkUrl(origin: string, path: string): string {
  return `${origin.replace(/\/+$/, "")}${path}`;
}

/**
 * 管理员发给家长的那段话：这是什么、点哪里、能看到什么。
 * 用中文写（给家长看的，不跟着管理员界面的语言走），所以调用方要传中文的翻译函数。
 */
export function parentLinkMessage(
  { url, username }: { url: string; username: string },
  t: TFunction,
): string {
  return [
    t("Here is the study record of {{username}}: how many questions per day, how practice went and how much quota is used.", {
      username,
    }),
    t("Open: {{url}}", { url }),
    t("No sign-in needed. Chats and photos are not shown. Please do not pass the link on."),
  ].join("\n");
}
