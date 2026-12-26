import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AdminUsersPage from "@/app/(admin)/admin/users/page";

// 管理员在用户页给学生开、换、关家长链接。走真实的页面和真实的 admin-api，网络换成假服务器。

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), replace: vi.fn(), ensureLanguage: vi.fn() }));

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  apiFetch: (...args: unknown[]) => mocks.fetch(...args),
  apiUrl: (path: string) => path,
}));
vi.mock("@/lib/auth", () => ({
  fetchAuthStatus: async () => ({ authenticated: true, role: "admin", username: "admin" }),
}));
vi.mock("next/navigation", () => {
  const router = { replace: mocks.replace };
  return { useRouter: () => router };
});
vi.mock("@/i18n/core", () => ({ ensureLanguage: mocks.ensureLanguage }));

const { fill, i18n } = vi.hoisted(() => {
  const fill = (key: string, options?: Record<string, string | number>) =>
    options ? key.replace(/\{\{(\w+)\}\}/g, (_match, name) => String(options[name] ?? "")) : key;
  return { fill, i18n: { language: "en", t: fill, getFixedT: () => fill } };
});
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: fill, i18n }) }));

const ACCOUNTS = [
  { id: "u1", username: "xiaoming", role: "user", created_at: "2026-12-01T00:00:00Z", preset: "student", grade: 8 },
  { id: "u3", username: "wang", role: "user", created_at: "2026-12-03T00:00:00Z", preset: "standard" },
];

function answer(status: number, body: unknown) {
  return { ok: status < 400, status, headers: new Headers(), json: async () => body };
}

const NONE = { active: false, path: null, created_at: null };
const link = (token: string) => ({ active: true, path: `/parent/${token}`, created_at: "2026-12-16T01:00:00Z" });

/** 服务器上这个学生现在的链接；POST 会换一个新的，DELETE 会清掉。 */
function serve(initial: unknown = NONE, { refuse }: { refuse?: "post" | "delete" | "get" } = {}) {
  let current = initial;
  let counter = 0;
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (url === "/api/auth/users" && method === "GET") return answer(200, ACCOUNTS);
    if (/\/users\/xiaoming\/parent-link$/.test(url)) {
      if (method === "GET") return refuse === "get" ? answer(503, { detail: "Parent link unreadable" }) : answer(200, current);
      if (method === "POST") {
        if (refuse === "post") return answer(500, { detail: "disk full" });
        counter += 1;
        current = link(`tok-${counter}`);
        return answer(200, current);
      }
      if (method === "DELETE") {
        if (refuse === "delete") return answer(500, { detail: "disk full" });
        current = NONE;
        return answer(200, NONE);
      }
    }
    return answer(404, {});
  });
}

const calls = (route: RegExp, method: string) =>
  mocks.fetch.mock.calls.filter(([url, init]) => route.test(String(url)) && (init?.method ?? "GET") === method);

async function openDialog() {
  await act(async () => {
    render(<AdminUsersPage />);
  });
  await screen.findByText("xiaoming");
  await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "More actions for xiaoming" }));
  await act(async () => {
    fireEvent.click(screen.getByRole("menuitem", { name: "Parent link" }));
  });
  return screen.getByRole("dialog");
}

beforeEach(() => {
  mocks.fetch.mockReset();
  mocks.replace.mockReset();
  mocks.ensureLanguage.mockReset();
  mocks.ensureLanguage.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe("the parent link of a student, as the administrator sees it", () => {
  it("offers the action to students only", async () => {
    serve();
    await act(async () => {
      render(<AdminUsersPage />);
    });
    await screen.findByText("xiaoming");
    fireEvent.click(screen.getByRole("button", { name: "More actions for wang" }));
    expect(screen.getByRole("menuitem", { name: "Reset password" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Parent link" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More actions for xiaoming" }));
    expect(screen.getByRole("menuitem", { name: "Parent link" })).toBeTruthy();
  });

  it("starts with nothing, makes a link on request and gives the message to send", async () => {
    serve();
    const dialog = await openDialog();
    expect(await within(dialog).findByRole("button", { name: "Create parent link" })).toBeTruthy();
    expect(within(dialog).queryByLabelText("Message to send")).toBeNull();

    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Create parent link" }));
    });
    expect(calls(/parent-link$/, "POST")).toHaveLength(1);
    const message = (await within(dialog).findByLabelText("Message to send")) as HTMLTextAreaElement;
    expect(message.value).toContain(`Open: ${window.location.origin}/parent/tok-1`);
    expect(message.value).toContain("xiaoming");
  });

  it("shows the link that already exists without making another one", async () => {
    serve(link("tok-old"));
    const dialog = await openDialog();
    const message = (await within(dialog).findByLabelText("Message to send")) as HTMLTextAreaElement;
    expect(message.value).toContain("/parent/tok-old");
    expect(calls(/parent-link$/, "POST")).toHaveLength(0);
  });

  it("asks before making a new link, because the old one stops working", async () => {
    serve(link("tok-old"));
    const dialog = await openDialog();
    await within(dialog).findByLabelText("Message to send");

    fireEvent.click(within(dialog).getByRole("button", { name: "Make a new link" }));
    expect(within(dialog).getByText("Make a new link? The old one stops working at once.")).toBeTruthy();
    expect(calls(/parent-link$/, "POST")).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    expect(calls(/parent-link$/, "POST")).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole("button", { name: "Make a new link" }));
    await act(async () => {
      fireEvent.click(within(dialog).getAllByRole("button", { name: "Make a new link" })[0]);
    });
    await waitFor(() =>
      expect((within(dialog).getByLabelText("Message to send") as HTMLTextAreaElement).value).toContain("/parent/tok-1"),
    );
    expect(calls(/parent-link$/, "POST")).toHaveLength(1);
  });

  it("asks before turning the link off, then offers to make one again", async () => {
    serve(link("tok-old"));
    const dialog = await openDialog();
    await within(dialog).findByLabelText("Message to send");

    fireEvent.click(within(dialog).getByRole("button", { name: "Turn off" }));
    expect(within(dialog).getByText("Turn off the link? The parent will no longer be able to open it.")).toBeTruthy();
    expect(calls(/parent-link$/, "DELETE")).toHaveLength(0);

    await act(async () => {
      fireEvent.click(within(dialog).getAllByRole("button", { name: "Turn off" })[0]);
    });
    await within(dialog).findByRole("button", { name: "Create parent link" });
    expect(calls(/parent-link$/, "DELETE")).toHaveLength(1);
    expect(within(dialog).queryByLabelText("Message to send")).toBeNull();
  });

  it("says so when the server refuses, and keeps what it had", async () => {
    serve(link("tok-old"), { refuse: "delete" });
    const dialog = await openDialog();
    await within(dialog).findByLabelText("Message to send");
    fireEvent.click(within(dialog).getByRole("button", { name: "Turn off" }));
    await act(async () => {
      fireEvent.click(within(dialog).getAllByRole("button", { name: "Turn off" })[0]);
    });
    expect((await within(dialog).findByRole("alert")).textContent).toContain("disk full");
    expect((within(dialog).getByLabelText("Message to send") as HTMLTextAreaElement).value).toContain("/parent/tok-old");
  });

  it("says so when it cannot read the link, and offers nothing to press", async () => {
    serve(NONE, { refuse: "get" });
    const dialog = await openDialog();
    expect((await within(dialog).findByRole("alert")).textContent).toContain("Parent link unreadable");
    expect(within(dialog).queryByRole("button", { name: "Create parent link" })).toBeNull();
  });
});
