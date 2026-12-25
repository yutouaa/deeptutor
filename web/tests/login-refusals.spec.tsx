import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import LoginPage from "@/app/(auth)/login/page";
import { login } from "@/lib/auth";

// 登录被拒的三种情况，学生在页面上要看到各自的话：
// 密码错（401）、账号被管理员停用（403）、失败太多次被锁（429，带 Retry-After）。

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  apiFetch: (...args: unknown[]) => mocks.fetch(...args),
  apiUrl: (path: string) => path,
  setRuntimeAuthEnabled: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, number | string>) =>
      options
        ? key.replace(/\{\{(\w+)\}\}/g, (_match, name) => String(options[name] ?? ""))
        : key,
    i18n: { language: "en" },
  }),
}));

vi.mock("@/features/student-shell/language", () => ({
  adoptStudentLanguage: vi.fn().mockResolvedValue(undefined),
}));

/** One refused sign-in, shaped like the server's answer. */
function refuse(status: number, detail: string, headers: Record<string, string> = {}) {
  mocks.fetch.mockImplementation(async (url: string) => {
    if (url === "/api/auth/login") {
      return {
        ok: false,
        status,
        headers: new Headers(headers),
        json: async () => ({ detail }),
      };
    }
    // The page asks who is signed in and whether this is a fresh install: nobody, and no.
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({ enabled: true, authenticated: false, has_users: true }),
    };
  });
}

beforeEach(() => {
  localStorage.clear();
  mocks.fetch.mockReset();
  mocks.replace.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("login() keeps what the page needs to explain a refusal", () => {
  it("returns the status and how long a locked account must wait", async () => {
    refuse(429, "Too many failed sign-in attempts. Try again in 9 min.", {
      "Retry-After": "523",
    });
    await expect(login("xiaoming", "wrong")).resolves.toEqual({
      ok: false,
      error: "Too many failed sign-in attempts. Try again in 9 min.",
      status: 429,
      retryAfterSeconds: 523,
    });
  });

  it("leaves the wait out when the header is missing or not a number", async () => {
    refuse(429, "Too many failed sign-in attempts. Try again in 9 min.", {
      "Retry-After": "soon",
    });
    const result = await login("xiaoming", "wrong");
    expect(result.status).toBe(429);
    expect(result.retryAfterSeconds).toBeUndefined();
  });

  it("returns the status for a plain wrong password too", async () => {
    refuse(401, "Incorrect username or password");
    const result = await login("xiaoming", "wrong");
    expect(result).toMatchObject({ ok: false, status: 401 });
  });
});

describe("the login page words each refusal", () => {
  async function submit() {
    render(<LoginPage />);
    fireEvent.change(await screen.findByLabelText(/username/i), {
      target: { value: "xiaoming" },
    });
    fireEvent.change(document.getElementById("password") as HTMLInputElement, {
      target: { value: "wrong-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  }

  it("says how many minutes to wait when the account is locked", async () => {
    // The page words this itself (in the page's language), not the server's English.
    refuse(429, "locked", { "Retry-After": "523" });
    await submit();
    expect(
      await screen.findByText("Too many failed sign-in attempts. Try again in 9 min."),
    ).toBeInTheDocument();
  });

  it("rounds a part minute up and never says 0", async () => {
    refuse(429, "x", { "Retry-After": "5" });
    await submit();
    expect(
      await screen.findByText("Too many failed sign-in attempts. Try again in 1 min."),
    ).toBeInTheDocument();
  });

  it("tells a student whose account was switched off to ask the administrator", async () => {
    refuse(403, "Account disabled");
    await submit();
    expect(
      await screen.findByText(
        "This account has been disabled. Please contact the administrator.",
      ),
    ).toBeInTheDocument();
  });

  it("keeps the server's words for a 403 that is not about a disabled account", async () => {
    refuse(403, "Sign-in is only available from a private DeepTutor origin");
    await submit();
    expect(
      await screen.findByText("Sign-in is only available from a private DeepTutor origin"),
    ).toBeInTheDocument();
  });

  it("still shows the ordinary message for a wrong password", async () => {
    refuse(401, "Incorrect username or password");
    await submit();
    await waitFor(() => expect(screen.getByText("Login failed")).toBeInTheDocument());
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("keeps the message's place while the next try is on its way, and announces the same words again", async () => {
    refuse(401, "Incorrect username or password");
    await submit();
    const first = await screen.findByRole("alert");

    // 第二次点下去、服务器还没答：那块还占着位置（按钮不动），只是看不见、也不念。
    const server = mocks.fetch.getMockImplementation()!;
    let answer: () => void = () => undefined;
    mocks.fetch.mockImplementation(async (url: string) => {
      if (url === "/api/auth/login") await new Promise<void>((resolve) => (answer = resolve));
      return server(url);
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("button", { name: "Signing in…" })).toBeDisabled();
    expect(first).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();

    // 又错了，话一样：换成一个新的提示，读屏才会再念一遍。
    answer();
    const second = await screen.findByRole("alert");
    expect(second).toHaveTextContent("Login failed");
    expect(second).not.toBe(first);
  });
});
