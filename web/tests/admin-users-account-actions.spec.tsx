import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AdminUsersPage from "@/app/(admin)/admin/users/page";
import { subscribeNotifications } from "@/lib/notifications";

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

vi.mock("@/i18n/core", () => ({ ensureLanguage: mocks.ensureLanguage }));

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

/** 标着「已停用」的行。 */
const disabledRows = () => screen.getAllByRole("listitem").filter((row) => within(row).queryByText("Account disabled"));

const moreOf = (username: string) => screen.getByRole("button", { name: `More actions for ${username}` });

/** 点一行的「⋯」，再点菜单里的一项。 */
function choose(username: string, item: string) {
  fireEvent.click(moreOf(username));
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: item }));
}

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
    choose("xiaoming", "Reset password");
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
    choose("wang", "Reset password");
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
    choose("xiaoming", "Reset password");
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
    choose("xiaoming", "Reset password");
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
    choose("wang", "Reset password");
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

  it("closes on Escape or a press outside while it is still the form, and focuses the message once reset", async () => {
    await mount();
    choose("wang", "Reset password");
    await waitFor(() => expect(screen.getByLabelText("New password (≥ 8 chars)")).toHaveFocus());
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    choose("wang", "Reset password");
    fireEvent.mouseDown(screen.getByRole("dialog").parentElement as HTMLElement);
    expect(screen.queryByRole("dialog")).toBeNull();

    choose("wang", "Reset password");
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("New password (≥ 8 chars)"), {
      target: { value: "a-fine-password" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reset password" }));
    await screen.findByTestId("password-reset-result");
    // The form's submit button is gone; focus must not fall out of the dialog.
    await waitFor(() => expect(within(dialog).getByLabelText("Message to send")).toHaveFocus());
  });

  it("does not throw the one-time password away when the click lands outside the card", async () => {
    await mount();
    choose("wang", "Reset password");
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("New password (≥ 8 chars)"), {
      target: { value: "a-fine-password" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reset password" }));
    await screen.findByTestId("password-reset-result");

    // The new password is shown once: a press outside the card must not close it.
    fireEvent.mouseDown(screen.getByRole("dialog").parentElement as HTMLElement);
    expect(screen.getByTestId("password-reset-result")).toBeInTheDocument();
  });
});

describe("disabling and enabling an account", () => {
  it("asks first, then switches the account off and marks the row", async () => {
    await mount();
    expect(disabledRows()).toHaveLength(1); // lihua already is

    choose("xiaoming", "Disable");
    const confirm = screen.getByRole("alertdialog");
    expect(confirm).toHaveTextContent("xiaoming will not be able to sign in");
    expect(sent(/\/disabled$/)).toEqual([]); // nothing happens before the answer

    fireEvent.click(within(confirm).getByRole("button", { name: "Disable account" }));
    await waitFor(() => expect(disabledRows()).toHaveLength(2));
    expect(sent(/\/disabled$/)).toEqual([
      { url: "/api/auth/users/xiaoming/disabled", body: { disabled: true } },
    ]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(moreOf("xiaoming"));
    expect(screen.getByRole("menuitem", { name: "Enable" })).toBeInTheDocument();
  });

  it("leaves the account alone when the administrator cancels", async () => {
    await mount();
    choose("xiaoming", "Disable");
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
    expect(sent(/\/disabled$/)).toEqual([]);
    expect(disabledRows()).toHaveLength(1);
  });

  it("gives the focus back to the row's button when the question is answered with Cancel", async () => {
    await mount();
    choose("xiaoming", "Disable");
    const cancel = within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" });
    expect(cancel).toHaveFocus();
    fireEvent.click(cancel);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(moreOf("xiaoming")).toHaveFocus();
  });

  it("restores a disabled account at once, with no question", async () => {
    await mount();
    choose("lihua", "Enable");

    await waitFor(() => expect(disabledRows()).toHaveLength(0));
    expect(sent(/\/disabled$/)).toEqual([
      { url: "/api/auth/users/lihua/disabled", body: { disabled: false } },
    ]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(moreOf("lihua"));
    expect(screen.getByRole("menuitem", { name: "Disable" })).toBeInTheDocument();
  });

  it("marks the button as running until the server answers, so it is not pressed twice", async () => {
    await mount();
    let done: () => void = () => undefined;
    mocks.fetch.mockImplementationOnce(() => new Promise((resolve) => { done = () => resolve(answer(200, { ok: true })); }));
    choose("lihua", "Enable");
    expect(moreOf("lihua")).toHaveAttribute("aria-busy", "true");
    fireEvent.click(moreOf("lihua"));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(moreOf("xiaoming")).not.toHaveAttribute("aria-busy");

    await act(async () => done());
    expect(moreOf("lihua")).not.toHaveAttribute("aria-busy");
    expect(disabledRows()).toHaveLength(0);
  });

  it("also raises a refusal as a toast: the alert at the top is out of sight further down the list", async () => {
    const toasts: string[] = [];
    const stop = subscribeNotifications((toast) => toasts.push(`${toast.tone}: ${toast.message}`));
    try {
      await mount();
      mocks.fetch.mockImplementationOnce(async () => answer(400, { detail: "Could not switch it on" }));
      choose("lihua", "Enable");
      expect(await screen.findByText("Could not switch it on")).toBeInTheDocument();
      expect(toasts).toEqual(["error: Could not switch it on"]);
      expect(moreOf("lihua")).not.toHaveAttribute("aria-busy");
      expect(disabledRows()).toHaveLength(1);
    } finally {
      stop();
    }
  });

  it("says so when the server refuses and leaves the row as it was", async () => {
    mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/users" && (init?.method ?? "GET") === "GET") return answer(200, ACCOUNTS);
      return answer(400, { detail: "You cannot disable your own account" });
    });
    await mount();
    choose("xiaoming", "Disable");
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Disable account" }),
    );

    expect(await screen.findByText("You cannot disable your own account")).toBeInTheDocument();
    expect(disabledRows()).toHaveLength(1);
  });
});

// 删除：学生的聊天记录和照片随账号一起删（服务器端先停用账号，再清数据）。
const PURGE_FAILED =
  "The account was switched off, but some of its chats or photos could not be removed. Check the server log, then delete the account again.";

/** A server with the delete routes; `keep` is the one account a batch cannot delete; `refuse` answers 500 and leaves the account switched off, as the real one does. */
function serveDeletes({ refuse, keep }: { refuse?: string; keep?: string } = {}) {
  let accounts: Array<Record<string, unknown>> = ACCOUNTS.map((account) => ({ ...account }));
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (url === "/api/auth/users" && method === "GET") return answer(200, accounts);
    const target = /^\/api\/auth\/users\/([^/]+)$/.exec(url);
    if (target && method === "DELETE") {
      const name = decodeURIComponent(target[1]);
      if (refuse) {
        accounts = accounts.map((a) => (a.username === name ? { ...a, disabled: true } : a));
        return answer(500, { detail: refuse });
      }
      accounts = accounts.filter((a) => a.username !== name);
      return answer(200, { ok: true });
    }
    if (url === "/api/auth/users/batch-delete" && method === "POST") {
      const names: string[] = JSON.parse(String(init?.body)).usernames;
      const gone = names.filter((name) => name !== keep);
      accounts = accounts.filter((a) => !gone.includes(String(a.username)));
      return answer(200, {
        ok: true,
        deleted_count: gone.length,
        failed_count: names.length - gone.length,
        results: names.map((username) => ({ username, ok: username !== keep, error: username === keep ? "busy" : null })),
      });
    }
    return answer(404, {});
  });
}

/** Paths of the delete requests the page sent. */
function deleted() {
  return mocks.fetch.mock.calls
    .filter(([, init]) => init?.method === "DELETE")
    .map(([url]) => String(url));
}

describe("deleting an account", () => {
  it("says that a student's chats and photos are deleted with the account, before anything is sent", async () => {
    serveDeletes();
    await mount();
    choose("xiaoming", "Delete");

    const confirm = screen.getByRole("alertdialog");
    expect(confirm).toHaveTextContent("together with their chats and photos");
    expect(confirm).toHaveTextContent("The plan record is kept");
    expect(deleted()).toEqual([]);
  });

  it("does not say that about an ordinary account, whose data is not deleted", async () => {
    serveDeletes();
    await mount();
    choose("wang", "Delete");

    const confirm = screen.getByRole("alertdialog");
    expect(confirm).toHaveTextContent("and its assignments");
    expect(confirm).not.toHaveTextContent("chats and photos");
  });

  it("sends the delete and takes the account off the list", async () => {
    serveDeletes();
    await mount();
    choose("xiaoming", "Delete");
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete user" }));

    await waitFor(() => expect(screen.queryByText("xiaoming")).toBeNull());
    expect(deleted()).toEqual(["/api/auth/users/xiaoming"]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("says so when the data could not be removed, and shows the account as switched off", async () => {
    serveDeletes({ refuse: PURGE_FAILED });
    await mount();
    expect(disabledRows()).toHaveLength(1); // lihua already is

    choose("xiaoming", "Delete");
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete user" }));

    expect(await screen.findByText(PURGE_FAILED)).toBeInTheDocument();
    // The server switched the account off before it tried; the list says so instead of
    // showing a student who can still sign in.
    await waitFor(() => expect(disabledRows()).toHaveLength(2));
    expect(screen.getByText("xiaoming")).toBeInTheDocument();
  });

  it("tells the administrator in the batch question that students' chats and photos go too", async () => {
    serveDeletes();
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByLabelText("Select xiaoming"));
    fireEvent.click(screen.getByLabelText("Select wang"));
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));

    const confirm = screen.getByRole("alertdialog");
    expect(confirm).toHaveTextContent("removes 2 accounts");
    expect(confirm).toHaveTextContent("chats and photos are deleted with the account");
    expect(confirm).toHaveTextContent("plan records are kept");
  });
});

describe("deleting several accounts", () => {
  async function deleteBoth() {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByLabelText("Select xiaoming"));
    fireEvent.click(screen.getByLabelText("Select wang"));
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("alertdialog")).getAllByRole("button").at(-1)!);
    });
  }

  it("ends choosing once all of them are gone", async () => {
    serveDeletes();
    await deleteBoth();
    expect(screen.queryByText("xiaoming")).toBeNull();
    expect(screen.queryByText("wang")).toBeNull();
    expect(screen.queryAllByRole("checkbox")).toEqual([]);
  });

  it("keeps the one that could not be deleted ticked, and names it", async () => {
    serveDeletes({ keep: "wang" });
    await deleteBoth();
    expect(screen.queryByText("xiaoming")).toBeNull();
    expect(screen.getByLabelText("Select wang")).toBeChecked();
    expect(screen.getByRole("alert")).toHaveTextContent("1 users could not be deleted: wang");
  });
});

describe("the account list", () => {
  it("writes how many accounts there are, how many a search found, and says so when it found none", async () => {
    await mount();
    expect(screen.getByText("3 users, 1 disabled")).toBeVisible();
    const search = (value: string) => fireEvent.change(screen.getByLabelText("Search users"), { target: { value } });
    search("xiao");
    expect(screen.getByText(/^\d of 3 users$/)).toBeVisible();
    search("nobody");
    expect(screen.getByText("0 of 3 users")).toBeVisible();
    expect(screen.queryAllByRole("listitem")).toEqual([]);
    fireEvent.click(screen.getAllByRole("button", { name: "Clear search" }).at(-1)!);
    expect(screen.getByText("xiaoming")).toBeVisible();
  });

  it("does not leave the page from a name while accounts are being ticked", async () => {
    await mount();
    expect(screen.getByRole("link", { name: "xiaoming" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    expect(screen.queryByRole("link", { name: "xiaoming" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("link", { name: "xiaoming" })).toBeInTheDocument();
  });


  it("stays on screen with its search and selection while it is read again, but cannot be acted on", async () => {
    await mount();
    fireEvent.change(screen.getByLabelText("Search users"), { target: { value: "xiao" } });
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByLabelText("Select xiaoming"));
    const row = screen.getByText("xiaoming").closest("li") as HTMLElement;

    let done: () => void = () => undefined;
    mocks.fetch.mockImplementationOnce(() => new Promise((resolve) => { done = () => resolve(answer(200, ACCOUNTS)); }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

    expect(screen.queryByText("Loading users…")).toBeNull();
    expect(screen.getByLabelText("Search users")).toHaveValue("xiao");
    expect(row.isConnected).toBe(true);
    expect(row.closest("[inert]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Delete selected" })).toBeDisabled();

    await act(async () => done());
    expect(screen.getByText("xiaoming").closest("li")).toBe(row);
    expect(row.closest("[inert]")).toBeNull();
    expect(screen.getByLabelText("Select xiaoming")).toBeChecked();
    expect(screen.getByRole("button", { name: "Delete selected" })).toBeEnabled();
  });

  it("reads the open editors again on Refresh, not only the list", async () => {
    await mount();
    const grantReads = () => mocks.fetch.mock.calls.filter(([url]) => /\/users\/u3\/grants$/.test(String(url))).length;
    fireEvent.click(moreOf("wang"));
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Manage assignments" }));
    });
    await waitFor(() => expect(grantReads()).toBe(1));

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(grantReads()).toBe(2));
  });

  it("does not call a student's access 'not configured': only an ordinary account has access to set", async () => {
    await mount();
    expect(screen.getAllByText(/Not configured/).map((text) => text.closest("li"))).toEqual([
      screen.getByText("wang").closest("li"),
    ]);
  });

  it("keeps the actions of an account in one menu, delete last", async () => {
    await mount();
    fireEvent.click(moreOf("xiaoming"));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Set up a plan",
      "Parent link",
      "Reset password",
      "Disable",
      "Delete",
    ]);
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
