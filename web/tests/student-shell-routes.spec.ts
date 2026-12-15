import { describe, expect, it } from "vitest";
import { isStudentRouteAllowed } from "@/features/student-shell/routes";
import { studentRedirectTarget } from "@/features/student-shell/StudentRouteGuard";

describe("isStudentRouteAllowed", () => {
  it("opens the chat, the account page and the mistake book, with or without detail", () => {
    for (const path of [
      "/",
      "/chat",
      "/chat/abc",
      "/chat/",
      "/account",
      "/account/",
      "/chat?x=1",
      "/account#top",
      "/mistakes",
      "/mistakes/",
    ]) {
      expect(isStudentRouteAllowed(path), path).toBe(true);
    }
  });

  it("closes everything else", () => {
    for (const path of [
      "/knowledge",
      "/books",
      "/reading",
      "/admin",
      "/admin/users",
      "/settings",
      "/settings/usage",
      "/profile",
      "/memory",
      "/notebook",
      "/chatter",
      "/accounting",
      "/mistakes-admin",
    ]) {
      expect(isStudentRouteAllowed(path), path).toBe(false);
    }
    expect(isStudentRouteAllowed(null)).toBe(true);
  });
});

describe("studentRedirectTarget", () => {
  it("leaves a student alone on their own pages", () => {
    expect(studentRedirectTarget("/chat", false)).toBeNull();
    expect(studentRedirectTarget("/chat/abc", false)).toBeNull();
    expect(studentRedirectTarget("/account", false)).toBeNull();
  });

  it("sends a student home from pages that are not theirs", () => {
    expect(studentRedirectTarget("/knowledge", false)).toBe("/chat");
    expect(studentRedirectTarget("/admin/users", false)).toBe("/chat");
    expect(studentRedirectTarget("/settings/usage", false)).toBe("/chat");
  });

  it("holds a student at the password form until they have set their own", () => {
    expect(studentRedirectTarget("/chat", true)).toBe("/account?change=1");
    expect(studentRedirectTarget("/knowledge", true)).toBe("/account?change=1");
    expect(studentRedirectTarget("/account", true)).toBeNull();
  });
});
