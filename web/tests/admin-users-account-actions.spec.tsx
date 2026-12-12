import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AdminUsersPage from "@/app/(admin)/admin/users/page";

// 管理员用户页上给账号的三个动作：重置密码、停用、恢复，以及新建时随机生成密码。
// 走真实的页面和真实的 admin-api，只把网络请求换成假服务器，这样请求的路径和内容也一并验证。

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  replace: vi.fn(),
  ensureLanguage: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  apiFetch: (...args: unknown[]) => mocks.fetch(...args),
  apiUrl: (path: string) => path,
}));

vi.mock("@/lib/auth", () => ({
  fetchAuthStatus: async () => ({ authenticated: true, role: "admin", username: "admin" }),
}));

// A router that is the same object on every render, as Next's is: the page reloads its list
// whenever the router changes, so a fresh object each time would reload forever.
vi.mock("next/navigation", () => {
  const router = { replace: mocks.replace };
  return { useRouter: () => router };
});

vi.mock("@/i18n/init", () => ({ ensureLanguage: mocks.ensureLanguage }));

// 管理员界面是英文；给学生的消息向 "zh" 要，回来带 [zh] 标记，好和管理员自己的话区分开。
const { fill, i18n } = vi.hoisted(() => {
  const fill = (key: string, options?: Record<string, string | number>) =>
    options ? key.replace(/\{\{(\w+)\}\}/g, (_match, name) => String(options[name] ?? "")) : key;
  return {
    fill,
    i18n: {
      language: "en",
      t: fill,
      getFixedT: (language: string) => (key: string, options?: Record<string, string | number>) =>
        `[${language}] ${fill(key, options)}`,
    },
  };
});

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: fill, i18n }),
}));

const ACCOUNTS = [
  { id: "u1", username: "xiaoming", role: "user", created_at: "2026-12-01T00:00:00Z", preset: "student" },
  {
    id: "u2",
    username: "lihua",
    role: "user",
    created_at: "2026-12-02T00:00:00Z",
    preset: "student",
    disabled: true,
  },
  { id: "u3", username: "wang", role: "user", created_at: "2026-12-03T00:00:00Z", preset: "standard" },
];

function answer(status: number, body: unknown) {
  return { ok: status < 400, status, headers: new Headers(), json: async () => body };
}

/** The server as the admin page sees it; `refuseReset` makes the password route say no. */
function serve({ refuseReset }: { refuseReset?: string } = {}) {
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (url === "/api/auth/users" && method === "GET") return answer(200, ACCOUNTS);
    if (/\/password$/.test(url) && method === "PUT") {
      return refuseReset ? answer(404, { detail: refuseReset }) : answer(200, { ok: true });
    }
    if (/\/disabled$/.test(url) && method === "PUT") return answer(200, { ok: true });
    return answer(404, {});
  });
}

/** Requests the page made to one route, with their JSON bodies. */
function sent(route: RegExp) {
  return mocks.fetch.mock.calls
    .filter(([url, init]) => route.test(String(url)) && init?.method === "PUT")
    .map(([url, init]) => ({ url: String(url), body: JSON.parse(String(init.body)) }));
}

async function mount() {
  // The page signs the administrator in and loads the list on its own, a few promises deep.
  await act(async () => {
    render(<AdminUsersPage />);
  });
  await screen.findByText("xiaoming");
  await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled());
}

beforeEach(() => {
  mocks.fetch.mockReset();
  mocks.replace.mockReset();
  mocks.ensureLanguage.mockReset();
  mocks.ensureLanguage.mockResolvedValue(undefined);
  serve();
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, "clipboard");
});

describe("resetting a password", () => {
  it("sends the new password for that account and hands back a message for the student", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Reset password for xiaoming" }));
    const dialog = screen.getByRole("dialog");

    fireEvent.click(within(dialog).getByRole("button", { name: "Generate" }));
    const field = within(dialog).getByLabelText("New password (≥ 8 chars)") as HTMLInputElement;
    expect(field.value).toMatch(/^[a-z2-9]{10}$/);
    const generated = field.value;

    fireEvent.click(within(dialog).getByRole("button", { name: "Reset password" }));

    expect(await screen.findByTestId("password-reset-result")).toBeInTheDocument();
    expect(sent(/\/password$/)).toEqual([
      { url: "/api/auth/users/xiaoming/password", body: { new_password: generated } },
    ]);
    const message = screen.getByLabelText("Message to send") as HTMLTextAreaElement;
    await waitFor(() => expect(message.value).toContain("[zh] Your DeepTutor password has been reset."));
    expect(message.value).toContain(`[zh] Username: xiaoming`);
    expect(message.value).toContain(`[zh] Temporary password: ${generated}`);
    expect(message.value).toContain("/login");
  });

  it("writes the message in the administrator's own language for an ordinary account", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Reset password for wang" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("New password (≥ 8 chars)"), {
      target: { value: "a-fine-password" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reset password" }));

    const message = (await screen.findByLabelText("Message to send")) as HTMLTextAreaElement;
    expect(message.value).toContain("Temporary password: a-fine-password");
    expect(message.value).not.toContain("[zh]");
  });

  it("refuses a short password without asking the server", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Reset password for xiaoming" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("New password (≥ 8 chars)"), {
      target: { value: "short" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reset password" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Password must be at least 8 characters.",
    );
    expect(sent(/\/password$/)).toEqual([]);
  });

  it("shows the server's reason and keeps the form when the reset is refused", async () => {
    serve({ refuseReset: "User not found" });
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Reset password for xiaoming" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("New password (≥ 8 chars)"), {
      target: { value: "long-enough-1" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reset password" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("User not found");
    expect(screen.queryByTestId("password-reset-result")).toBeNull();
    expect(within(dialog).getByLabelText("New password (≥ 8 chars)")).toBeInTheDocument();
  });

  it("copies the message and closes with Done", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Reset password for wang" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("New password (≥ 8 chars)"), {
      target: { value: "a-fine-password" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reset password" }));
    await screen.findByTestId("password-reset-result");

    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toContain("Temporary password: a-fine-password");

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not throw the one-time password away when the click lands outside the card", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Reset password for wang" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("New password (≥ 8 chars)"), {
      target: { value: "a-fine-password" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reset password" }));
    await screen.findByTestId("password-reset-result");

    fireEvent.click(screen.getByRole("dialog"));
    expect(screen.getByTestId("password-reset-result")).toBeInTheDocument();
  });
});

describe("disabling and enabling an account", () => {
  it("asks first, then switches the account off and marks the row", async () => {
    await mount();
    expect(screen.getAllByText("Account disabled")).toHaveLength(1); // lihua already is

    fireEvent.click(screen.getByRole("button", { name: "Disable xiaoming" }));
    const confirm = screen.getByRole("alertdialog");
    expect(confirm).toHaveTextContent("xiaoming will not be able to sign in");
    expect(sent(/\/disabled$/)).toEqual([]); // nothing happens before the answer

    fireEvent.click(within(confirm).getByRole("button", { name: "Disable account" }));
    await waitFor(() => expect(screen.getAllByText("Account disabled")).toHaveLength(2));
    expect(sent(/\/disabled$/)).toEqual([
      { url: "/api/auth/users/xiaoming/disabled", body: { disabled: true } },
    ]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Enable xiaoming" })).toBeInTheDocument();
  });

  it("leaves the account alone when the administrator cancels", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Disable xiaoming" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
    expect(sent(/\/disabled$/)).toEqual([]);
    expect(screen.getAllByText("Account disabled")).toHaveLength(1);
  });

  it("restores a disabled account at once, with no question", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Enable lihua" }));

    await waitFor(() => expect(screen.queryByText("Account disabled")).toBeNull());
    expect(sent(/\/disabled$/)).toEqual([
      { url: "/api/auth/users/lihua/disabled", body: { disabled: false } },
    ]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Disable lihua" })).toBeInTheDocument();
  });

  it("says so when the server refuses and leaves the row as it was", async () => {
    mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/users" && (init?.method ?? "GET") === "GET") return answer(200, ACCOUNTS);
      return answer(400, { detail: "You cannot disable your own account" });
    });
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Disable xiaoming" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Disable account" }),
    );

    expect(await screen.findByText("You cannot disable your own account")).toBeInTheDocument();
    expect(screen.getAllByText("Account disabled")).toHaveLength(1);
  });
});

describe("the account list", () => {
  it("does not call a student's access 'not configured': it is fixed by the account type", async () => {
    await mount();
    expect(screen.getAllByText("Fixed by account type")).toHaveLength(2);
    expect(screen.getAllByText("Not configured")).toHaveLength(1); // wang, an ordinary account
  });
});

describe("creating an account", () => {
  it("fills in a readable password and shows it, so it can be sent", async () => {
    await mount();
    fireEvent.click(screen.getAllByRole("button", { name: "Add user" })[0]);
    const dialog = screen.getByRole("dialog");
    const field = within(dialog).getByLabelText("Password (≥ 8 chars)") as HTMLInputElement;
    expect(field.type).toBe("password");

    fireEvent.click(within(dialog).getByRole("button", { name: "Generate" }));
    expect(field.type).toBe("text");
    expect(field.value).toMatch(/^[a-z2-9]{10}$/);
  });
});
