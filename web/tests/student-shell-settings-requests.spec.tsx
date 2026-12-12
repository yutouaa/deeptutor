import React from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShellProvider } from "@/context/AppShellContext";
import { fetchAuthStatus, invalidateAuthStatusCache } from "@/lib/auth";
import {
  RECOVERY_PRINCIPAL_CHANGED,
  updateRecoveryPrincipal,
} from "@/lib/recovery-principal";
import {
  getShellProfile,
  rememberShellProfile,
  resetShellProfileForTests,
} from "@/lib/shell-profile";

// 学生没有设置页，服务端拒绝他们读正文字号和行距（GET /api/settings/display）。
// 学生的浏览器就不该去读：不然学生每打开一个页面都会有一个 403。

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/lib/api", () => ({
  apiFetch: (...args: unknown[]) => mocks.fetch(...args),
  apiUrl: (path: string) => path,
  setRuntimeAuthEnabled: vi.fn(),
}));

/** The server as it answers one signed-in account; typography is deliberately not the default. */
function serveAccount(preset: "student" | "learner") {
  mocks.fetch.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => {
      if (url === "/api/auth/status") {
        return {
          enabled: true,
          authenticated: true,
          user_id: "u1",
          role: "user",
          preset,
        };
      }
      if (url === "/api/settings/display") {
        return { content_font_scale: 150, content_line_spacing: "relaxed" };
      }
      return { language: "zh" };
    },
  }));
}

const requested = () => mocks.fetch.mock.calls.map(([url]) => url as string);
const scale = () =>
  document.documentElement.style.getPropertyValue("--learning-font-scale");

function mountShell() {
  return render(
    <AppShellProvider>
      <div />
    </AppShellProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  resetShellProfileForTests();
  mocks.fetch.mockReset();
  invalidateAuthStatusCache();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetShellProfileForTests();
  invalidateAuthStatusCache();
});

describe("the app shell's typography read", () => {
  it("is not made on a student's very first sign-in, before the browser has any hint", async () => {
    serveAccount("student");
    mountShell();

    await waitFor(() => expect(getShellProfile()).toBe("student"));
    // Let anything the status answer set off run to the end.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(requested()).toContain("/api/auth/status");
    expect(requested()).not.toContain("/api/settings/display");
    expect(scale()).toBe("1");
  });

  it("is not made on a student's later visits either", async () => {
    serveAccount("student");
    rememberShellProfile({ authenticated: true, role: "user", preset: "student" });
    updateRecoveryPrincipal({ enabled: true, authenticated: true, user_id: "u1" });
    mountShell();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(requested()).not.toContain("/api/settings/display");
    expect(scale()).toBe("1");
  });

  it("is still made for an ordinary account", async () => {
    serveAccount("learner");
    mountShell();

    await waitFor(() => expect(scale()).toBe("1.5"));
    expect(requested()).toContain("/api/settings/display");
  });

  it("is made again when someone else signs in on the same page after a student", async () => {
    serveAccount("student");
    mountShell();
    await waitFor(() => expect(getShellProfile()).toBe("student"));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(requested()).not.toContain("/api/settings/display");

    // The student signs out and an ordinary account signs in, without a reload.
    // invalidateAuthStatusCache() announces "no account" and so already sets
    // state in the provider: it belongs inside act with the status read.
    await act(async () => {
      serveAccount("learner");
      invalidateAuthStatusCache();
      await fetchAuthStatus();
    });

    await waitFor(() => expect(scale()).toBe("1.5"));
    expect(requested()).toContain("/api/settings/display");
  });
});

describe("the sign-in status answer", () => {
  it("remembers the shell before it announces the account", async () => {
    serveAccount("student");
    const shellWhenAnnounced: string[] = [];
    const onAnnounced = () => shellWhenAnnounced.push(getShellProfile());
    window.addEventListener(RECOVERY_PRINCIPAL_CHANGED, onAnnounced);
    try {
      await fetchAuthStatus();
    } finally {
      window.removeEventListener(RECOVERY_PRINCIPAL_CHANGED, onAnnounced);
    }

    // What starts requests on the announcement must already know the shell.
    expect(shellWhenAnnounced).toEqual(["student"]);
  });
});
