import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import LoginPage from "@/app/(auth)/login/page";
import RegisterPage from "@/app/(auth)/register/page";
import { StudentSignupForm } from "@/features/student-shell/SignupForm";
import { hasAcknowledgedAiNotice } from "@/features/student-shell/first-login";
import { signupErrorText, signupInputProblem } from "@/features/student-shell/signup-copy";
import { fetchSignupMode, signup } from "@/lib/auth";

// 学生自助注册：表单、注册页、登录页上的入口，以及 signup() 对服务端各种拒绝的整理。
// 请求换成假服务器，请求的路径和内容也一并验证。

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  replace: vi.fn(),
  adoptLanguage: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  apiFetch: (...args: unknown[]) => mocks.fetch(...args),
  apiUrl: (path: string) => path,
  setRuntimeAuthEnabled: vi.fn(),
}));

vi.mock("next/navigation", () => {
  const router = { replace: mocks.replace };
  return { useRouter: () => router, useSearchParams: () => new URLSearchParams() };
});

vi.mock("@/features/student-shell/language", () => ({
  adoptStudentLanguage: mocks.adoptLanguage,
}));

const { t } = vi.hoisted(() => ({
  t: (key: string, options?: Record<string, number | string>) =>
    options ? key.replace(/\{\{(\w+)\}\}/g, (_match, name) => String(options[name] ?? "")) : key,
}));
// 同一个对象每次渲染都返回：页面把 t 放进 effect 依赖，换对象会让它无限重新加载。
vi.mock("react-i18next", () => {
  const value = { t, i18n: { language: "en" } };
  return { useTranslation: () => value };
});

function answer(status: number, body: unknown, headers: Record<string, string> = {}) {
  return { ok: status < 400, status, headers: new Headers(headers), json: async () => body };
}

interface ServerOptions {
  mode?: "closed" | "invite" | "open";
  first?: boolean;
  signup?: ReturnType<typeof answer>;
}

/** The server as the sign-up pages see it. */
function serve({ mode = "invite", first = false, signup: signupAnswer }: ServerOptions = {}) {
  mocks.fetch.mockImplementation(async (url: string) => {
    if (url === "/api/auth/status") return answer(200, { enabled: true, authenticated: false });
    if (url === "/api/auth/is_first_user") return answer(200, { is_first_user: first });
    if (url === "/api/auth/signup/status") return answer(200, { mode });
    if (url === "/api/auth/signup") {
      return signupAnswer ?? answer(201, { ok: true, plan_name: null, plan_activated: false });
    }
    return answer(404, {});
  });
}

function signupCalls() {
  return mocks.fetch.mock.calls.filter(([url]) => url === "/api/auth/signup");
}

beforeEach(() => {
  localStorage.clear();
  mocks.fetch.mockReset();
  mocks.replace.mockReset();
  mocks.adoptLanguage.mockReset().mockResolvedValue(undefined);
  window.history.pushState({}, "", "/register");
});

afterEach(() => cleanup());

function fillForm({
  code,
  username = "xiaoming",
  password = "student-password-1",
  confirm = password,
  agree = true,
}: {
  code?: string;
  username?: string;
  password?: string;
  confirm?: string;
  /** 勾上「我已阅读并理解以上提示」。 */
  agree?: boolean;
}) {
  if (code !== undefined) {
    fireEvent.change(screen.getByLabelText(/invite code/i), { target: { value: code } });
  }
  fireEvent.change(screen.getByLabelText("Username"), { target: { value: username } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: confirm } });
  if (agree) fireEvent.click(screen.getByRole("checkbox"));
}

describe("what the sign-up form checks before it sends anything", () => {
  const ok = {
    username: "xiaoming",
    password: "student-password-1",
    confirmPassword: "student-password-1",
    inviteCode: "ABCD-EFGH-JKMN",
    mode: "invite" as const,
  };

  it("lets a good form through", () => {
    expect(signupInputProblem(ok)).toBeNull();
    expect(signupInputProblem({ ...ok, username: "张伟", mode: "open", inviteCode: "" })).toBeNull();
    expect(signupInputProblem({ ...ok, username: "kid@example.com" })).toBeNull();
    expect(signupInputProblem({ ...ok, username: "张伟+math@mail.example.com" })).toBeNull();
  });

  it.each([
    [{ username: "ab" }, "Use 3 to 64 letters"],
    [{ username: "has space" }, "Use 3 to 64 letters"],
    [{ username: "a/b@example.com" }, "Use 3 to 64 letters"],
    [{ username: `${"a".repeat(243)}@example.com` }, "Use 3 to 64 letters"],
    [{ password: "short", confirmPassword: "short" }, "Password must be at least 8 characters"],
    [{ password: "字".repeat(30), confirmPassword: "字".repeat(30) }, "Password is too long"],
    [{ confirmPassword: "different-password" }, "Passwords do not match"],
    [{ inviteCode: "  " }, "Enter your invite code"],
  ])("names the first problem: %j", (change, startsWith) => {
    expect(signupInputProblem({ ...ok, ...change })).toMatch(new RegExp(`^${startsWith}`));
  });

  it("does not ask for a code in open mode", () => {
    expect(signupInputProblem({ ...ok, mode: "open", inviteCode: "" })).toBeNull();
  });
});

describe("signup() keeps what the form needs to explain a refusal", () => {
  it("sends the code trimmed, and only when there is one", async () => {
    serve();
    await signup("xiaoming", "student-password-1", "  ABCD-EFGH-JKMN ");
    await signup("amy", "student-password-1");
    const bodies = signupCalls().map(([, init]) => JSON.parse(init.body));
    expect(bodies).toEqual([
      { username: "xiaoming", password: "student-password-1", invite_code: "ABCD-EFGH-JKMN" },
      { username: "amy", password: "student-password-1" },
    ]);
  });

  it("reports the plan the account was given", async () => {
    serve({ signup: answer(201, { ok: true, plan_name: "月卡", plan_activated: true }) });
    await expect(signup("xiaoming", "student-password-1", "X")).resolves.toEqual({
      ok: true,
      planName: "月卡",
      planActivated: true,
    });
  });

  it("returns the server's code, status and wait", async () => {
    serve({
      signup: answer(
        429,
        { detail: { code: "signup_throttled", message: "Too many wrong invite codes." } },
        { "Retry-After": "523" },
      ),
    });
    await expect(signup("xiaoming", "student-password-1", "X")).resolves.toEqual({
      ok: false,
      code: "signup_throttled",
      error: "Too many wrong invite codes.",
      status: 429,
      retryAfterSeconds: 523,
    });
  });

  it("calls a 422 from the server's own check invalid input", async () => {
    serve({ signup: answer(422, { detail: [{ msg: "Value error, Enter a valid email address" }] }) });
    const result = await signup("xiaoming", "student-password-1", "X");
    expect(result).toMatchObject({ ok: false, code: "invalid_input", status: 422 });
  });

  it("says so when the server cannot be reached", async () => {
    mocks.fetch.mockRejectedValue(new Error("offline"));
    await expect(signup("xiaoming", "student-password-1")).resolves.toEqual({
      ok: false,
      error: "Could not reach the server",
    });
  });

  it("reads anything unexpected as closed", async () => {
    mocks.fetch.mockResolvedValue(answer(200, { mode: "wide-open" }));
    await expect(fetchSignupMode()).resolves.toBe("closed");
    mocks.fetch.mockResolvedValue(answer(500, {}));
    await expect(fetchSignupMode()).resolves.toBe("closed");
    mocks.fetch.mockRejectedValue(new Error("offline"));
    await expect(fetchSignupMode()).resolves.toBe("closed");
  });
});

describe("the words for each refusal", () => {
  it.each([
    ["invite_invalid", "This invite code is not valid. Check it and try again."],
    ["invite_expired", "This invite code has expired. Ask for a new one."],
    ["invite_used_up", "This invite code has been used up. Ask for a new one."],
    ["invite_required", "Enter your invite code"],
    ["username_taken", "Account already exists"],
    ["signup_closed", "Sign-up is closed. Ask your administrator for an account."],
    ["daily_limit", "Today's sign-up limit has been reached. Please try again tomorrow."],
    ["invalid_input", "Check the username and password and try again."],
  ])("%s", (code, words) => {
    expect(signupErrorText(t as never, { ok: false, code })).toBe(words);
  });

  it("says how many minutes to wait, rounding a part minute up and never saying 0", () => {
    expect(signupErrorText(t as never, { ok: false, code: "signup_throttled", retryAfterSeconds: 523 })).toBe(
      "Too many wrong invite codes. Try again in 9 min.",
    );
    expect(signupErrorText(t as never, { ok: false, code: "signup_throttled", retryAfterSeconds: 5 })).toBe(
      "Too many wrong invite codes. Try again in 1 min.",
    );
    expect(signupErrorText(t as never, { ok: false, code: "signup_throttled" })).toBe(
      "Too many wrong invite codes. Try again in 10 min.",
    );
  });

  it("falls back to a network message, then a plain failure", () => {
    expect(signupErrorText(t as never, { ok: false, error: "Could not reach the server" })).toBe(
      "Network error. Check your connection and try again.",
    );
    expect(signupErrorText(t as never, { ok: false, error: "boom" })).toBe("Registration failed");
  });
});

describe("the sign-up form", () => {
  async function mount(props: React.ComponentProps<typeof StudentSignupForm>, options?: ServerOptions) {
    serve(options);
    await act(async () => {
      render(<StudentSignupForm {...props} />);
    });
  }

  it("asks for the code in invite mode and offers it as optional in open mode", async () => {
    await mount({ mode: "invite" });
    expect(screen.getByLabelText("Invite code")).toBeRequired();
    cleanup();
    await mount({ mode: "open" });
    expect(screen.getByLabelText("Invite code (optional)")).not.toBeRequired();
  });

  it("starts with the code from an invite link", async () => {
    await mount({ mode: "invite", initialInviteCode: "ABCD-EFGH-JKMN" });
    expect(screen.getByLabelText("Invite code")).toHaveValue("ABCD-EFGH-JKMN");
  });

  it("shows the AI notice and creates nothing until the student ticks it", async () => {
    await mount({ mode: "open" });
    expect(screen.getByRole("region", { name: "Before you start" })).toHaveTextContent(
      "Answers are written by AI and can be wrong",
    );
    fillForm({ agree: false });
    const create = screen.getByRole("button", { name: "Create account" });
    const tick = screen.getByRole("checkbox", { name: "I have read and understood the notice above" });
    expect(tick).not.toBeChecked();
    expect(create).toBeDisabled();
    // 在输入框里按回车也一样：不打勾就不发请求。
    fireEvent.submit(create.closest("form")!);
    expect(signupCalls()).toHaveLength(0);

    fireEvent.click(tick);
    expect(create).toBeEnabled();
    fireEvent.click(tick);
    expect(create).toBeDisabled();
  });

  it("remembers the tick for the new account, as first sign-in does", async () => {
    await mount({ mode: "open" });
    const server = mocks.fetch.getMockImplementation()!;
    mocks.fetch.mockImplementation(async (url: string) =>
      url === "/api/auth/status"
        ? answer(200, { enabled: true, authenticated: true, user_id: "u_new", preset: "student" })
        : server(url),
    );
    fillForm({});
    expect(hasAcknowledgedAiNotice("u_new")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/"));
    expect(hasAcknowledgedAiNotice("u_new")).toBe(true);
  });

  it("names a mistake without sending anything", async () => {
    await mount({ mode: "invite" });
    fillForm({ code: "ABCD-EFGH-JKMN", confirm: "typo-password-1" });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Passwords do not match");
    expect(signupCalls()).toHaveLength(0);
  });

  it("stops to say so when the code's plan did not open", async () => {
    await mount(
      { mode: "invite" },
      { signup: answer(201, { ok: true, plan_name: "月卡", plan_activated: false }) },
    );
    fillForm({ code: "abcd-efgh-jkmn" });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    const note = await screen.findByRole("status");
    expect(note).toHaveTextContent("Your account is ready");
    expect(note).toHaveTextContent("月卡, is not open yet");
    expect(note).toHaveTextContent("xiaoming");
    // 换语言会让注册页重新挂载、直接跳走，所以要等学生看完这句、自己点进去再换。
    expect(mocks.adoptLanguage).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "OK, go in" }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/"));
    expect(mocks.adoptLanguage).toHaveBeenCalledTimes(1);
  });

  it("signs the student in and sends them to the learning area", async () => {
    await mount({ mode: "invite" });
    fillForm({ code: "abcd-efgh-jkmn" });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/"));
    expect(signupCalls()).toHaveLength(1);
    expect(JSON.parse(signupCalls()[0][1].body)).toEqual({
      username: "xiaoming",
      password: "student-password-1",
      invite_code: "abcd-efgh-jkmn",
    });
    // 新账号的中文界面语言在进学习区之前就换好。
    expect(mocks.adoptLanguage).toHaveBeenCalledTimes(1);
  });

  it("shows the server's refusal in the page's words and lets the student try again", async () => {
    await mount({ mode: "invite" });
    mocks.fetch.mockImplementation(async (url: string) =>
      url === "/api/auth/signup"
        ? answer(403, { detail: { code: "invite_used_up", message: "used" } })
        : answer(404, {}),
    );
    fillForm({ code: "ABCD-EFGH-JKMN" });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This invite code has been used up. Ask for a new one.",
    );
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Create account" })).toBeEnabled();
  });
});

describe("the register page", () => {
  async function mountPage() {
    await act(async () => {
      render(<RegisterPage />);
    });
  }

  it("shows a placeholder, and the way to sign in, until it knows which page to draw", async () => {
    mocks.fetch.mockReturnValue(new Promise(() => undefined));
    await mountPage();
    expect(screen.getByRole("status", { name: "Loading…" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByText(/created by your administrator/i)).toBeNull();

    cleanup();
    serve({ mode: "invite" });
    await mountPage();
    await screen.findByLabelText("Invite code");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("offers the student form when the administrator switched sign-up on", async () => {
    serve({ mode: "invite" });
    await mountPage();
    expect(await screen.findByLabelText("Invite code")).toBeInTheDocument();
    expect(screen.queryByText(/created by your administrator/i)).toBeNull();
  });

  it("takes the code from an invite link", async () => {
    window.history.pushState({}, "", "/register?code=ABCD-EFGH-JKMN");
    serve({ mode: "invite" });
    await mountPage();
    expect(await screen.findByLabelText("Invite code")).toHaveValue("ABCD-EFGH-JKMN");
  });

  it("only says who to ask while sign-up is closed", async () => {
    serve({ mode: "closed" });
    await mountPage();
    expect(
      await screen.findByText(/Accounts are created by your administrator/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Invite code")).toBeNull();
    expect(screen.queryByLabelText("Password")).toBeNull();
  });

  it("keeps the first-administrator setup for a fresh install, whatever the switch says", async () => {
    serve({ mode: "open", first: true });
    await mountPage();
    expect(await screen.findByText("First user:")).toBeInTheDocument();
    expect(screen.queryByLabelText("Invite code")).toBeNull();
  });
});

describe("the sign-in page", () => {
  async function mountLogin() {
    await act(async () => {
      render(<LoginPage />);
    });
  }

  it("links to sign-up once the administrator switched it on", async () => {
    serve({ mode: "open" });
    await mountLogin();
    const link = await screen.findByRole("link", { name: "Create account" });
    expect(link.getAttribute("href")).toBe("/register");
    expect(screen.queryByText(/Accounts are created by your administrator/)).toBeNull();
  });

  it("does not guess the sign-up line before the server has answered", async () => {
    mocks.fetch.mockReturnValue(new Promise(() => undefined));
    await mountLogin();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.queryByText(/Accounts are created by your administrator/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Create account" })).toBeNull();
  });

  it("keeps saying who to ask while sign-up is closed", async () => {
    serve({ mode: "closed" });
    await mountLogin();
    expect(await screen.findByText(/Accounts are created by your administrator/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create account" })).toBeNull();
  });
});
