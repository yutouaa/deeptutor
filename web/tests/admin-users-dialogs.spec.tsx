import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AdminUsersPage from "@/app/(admin)/admin/users/page";

// 用户页上的「添加用户」「导入用户」两个对话框，以及批量勾选。
// 对话框用共享的 Dialog：Esc 能关、焦点留在框里；学生账号建好后显示一次的密码不能被框外的一次点击带走。

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), replace: vi.fn() }));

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

vi.mock("@/i18n/core", () => ({ ensureLanguage: async () => undefined }));

const { fill, i18n } = vi.hoisted(() => {
  const fill = (key: string, options?: Record<string, string | number>) =>
    options ? key.replace(/\{\{(\w+)\}\}/g, (_match, name) => String(options[name] ?? "")) : key;
  return {
    fill,
    i18n: {
      language: "en",
      t: fill,
      getFixedT: () => (key: string, options?: Record<string, string | number>) => fill(key, options),
    },
  };
});

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: fill, i18n }),
}));

const ACCOUNTS = [
  { id: "u1", username: "xiaoming", role: "user", created_at: "2026-12-01T00:00:00Z", preset: "student" },
  { id: "u2", username: "lihua", role: "user", created_at: "2026-12-02T00:00:00Z", preset: "student" },
  { id: "u3", username: "wang", role: "user", created_at: "2026-12-03T00:00:00Z", preset: "standard" },
];

function answer(status: number, body: unknown) {
  return { ok: status < 400, status, headers: new Headers(), json: async () => body };
}

function serve() {
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (url === "/api/auth/users" && method === "GET") return answer(200, ACCOUNTS);
    if (url === "/api/auth/users" && method === "POST") return answer(200, { user_id: "u9" });
    if (url === "/api/auth/users/import" && method === "POST") {
      return answer(200, {
        created_count: 1,
        failed_count: 1,
        results: [
          { row: 2, username: "new1", ok: true, error: null },
          { row: 3, username: "bad", ok: false, error: "Username already exists" },
        ],
      });
    }
    return answer(404, {});
  });
}

const posted = (route: string) =>
  mocks.fetch.mock.calls.filter(([url, init]) => url === route && init?.method === "POST");

async function mount() {
  await act(async () => {
    render(<AdminUsersPage />);
  });
  await screen.findByText("xiaoming");
  await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled());
}

beforeEach(() => {
  mocks.fetch.mockReset();
  mocks.replace.mockReset();
  serve();
});

afterEach(() => cleanup());

describe("the add-user dialog", () => {
  it("opens on the username field and closes with Escape without creating anything", async () => {
    await mount();
    fireEvent.click(screen.getAllByRole("button", { name: "Add user" })[0]);
    const dialog = screen.getByRole("dialog");
    await waitFor(() => expect(within(dialog).getByLabelText("Username (or email)")).toHaveFocus());

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(posted("/api/auth/users")).toEqual([]);
  });

  it("starts empty every time it is opened", async () => {
    await mount();
    fireEvent.click(screen.getAllByRole("button", { name: "Add user" })[0]);
    fireEvent.change(screen.getByLabelText("Username (or email)"), { target: { value: "half-typed" } });
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.click(screen.getAllByRole("button", { name: "Add user" })[0]);
    expect((screen.getByLabelText("Username (or email)") as HTMLInputElement).value).toBe("");
  });

  it("refuses an empty name or a short password before asking the server", async () => {
    await mount();
    fireEvent.click(screen.getAllByRole("button", { name: "Add user" })[0]);
    const dialog = screen.getByRole("dialog");

    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Username is required.");

    fireEvent.change(within(dialog).getByLabelText("Username (or email)"), { target: { value: "newkid" } });
    fireEvent.change(within(dialog).getByLabelText("Password (≥ 8 chars)"), { target: { value: "short" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Password must be at least 8 characters.");
    expect(posted("/api/auth/users")).toEqual([]);
  });

  it("marks the picked account type and creates that one", async () => {
    await mount();
    fireEvent.click(screen.getAllByRole("button", { name: "Add user" })[0]);
    const dialog = screen.getByRole("dialog");
    const types = within(dialog);
    expect(types.getAllByRole("button", { pressed: true }).map((button) => button.textContent)).toEqual(["Student"]);

    fireEvent.click(types.getByRole("button", { name: "Standard" }));
    expect(types.getAllByRole("button", { pressed: true }).map((button) => button.textContent)).toEqual(["Standard"]);
    // Only students have a grade.
    expect(within(dialog).queryByText("Grade")).toBeNull();
    fireEvent.change(within(dialog).getByLabelText("Username (or email)"), { target: { value: "teacher" } });
    fireEvent.change(within(dialog).getByLabelText("Password (≥ 8 chars)"), { target: { value: "a-fine-password" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
    await waitFor(() => expect(posted("/api/auth/users")).toHaveLength(1));
    expect(JSON.parse(String(posted("/api/auth/users")[0][1].body)).preset).toBe("standard");
  });

  it("creates a student and keeps the one-time password on screen until Done", async () => {
    await mount();
    fireEvent.click(screen.getAllByRole("button", { name: "Add user" })[0]);
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Username (or email)"), { target: { value: "newkid" } });
    fireEvent.change(within(dialog).getByLabelText("Password (≥ 8 chars)"), { target: { value: "a-fine-password" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));

    const invite = await screen.findByTestId("student-invite");
    expect(JSON.parse(String(posted("/api/auth/users")[0][1].body))).toEqual({
      username: "newkid",
      password: "a-fine-password",
      preset: "student",
    });
    // One heading for the step, not two (the card's own heading is off inside the dialog).
    expect(screen.getAllByRole("heading", { name: "Account created" })).toHaveLength(1);
    // The Create button is gone with the form; focus moves to the message instead of the page behind.
    await waitFor(() => expect(within(invite).getByLabelText("Message for the student")).toHaveFocus());

    // A mouse-down on the backdrop must not throw the password away.
    fireEvent.mouseDown(screen.getByRole("dialog").parentElement as HTMLElement);
    expect(screen.getByTestId("student-invite")).toBe(invite);

    fireEvent.click(within(invite).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes at once for an ordinary account", async () => {
    await mount();
    fireEvent.click(screen.getAllByRole("button", { name: "Add user" })[0]);
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Username (or email)"), { target: { value: "teacher" } });
    fireEvent.change(within(dialog).getByLabelText("Password (≥ 8 chars)"), { target: { value: "a-fine-password" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Standard" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(JSON.parse(String(posted("/api/auth/users")[0][1].body)).preset).toBe("standard");
  });
});

describe("the import dialog", () => {
  it("needs a file, then lists what was created and what failed", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Import users" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Import" })).toBeDisabled();

    const file = new File(["username,password,preset\nnew1,pw123456,student\n"], "kids.csv", { type: "text/csv" });
    fireEvent.change(within(dialog).getByLabelText("CSV file"), { target: { files: [file] } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Import" }));

    expect(await within(dialog).findByText("1 created, 1 failed")).toBeInTheDocument();
    expect(within(dialog).getByText("Username already exists")).toBeInTheDocument();
    expect(posted("/api/auth/users/import")).toHaveLength(1);

    // The title bar's cross and the footer's button are both called Close.
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" })[1]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes with Escape", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Import users" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("ticking accounts for a batch", () => {
  const startSelecting = async () => {
    await mount();
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
  };

  it("puts the rows' actions away while accounts are ticked, and brings them back on Cancel", async () => {
    await startSelecting();
    expect(screen.queryByRole("button", { name: "More actions for wang" })).toBeNull();
    expect(screen.queryByLabelText("Grade of xiaoming")).toBeNull();
    fireEvent.click(screen.getByLabelText("Select wang"));

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByRole("button", { name: "More actions for wang" })).toBeInTheDocument();
    // Starting again starts from nothing ticked.
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    expect(screen.getByText("0 users selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete selected" })).toBeDisabled();
  });

  it("ticks every account in view at once and unticks them again", async () => {
    await startSelecting();
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByText("3 users selected")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(screen.getByText("0 users selected")).toBeInTheDocument();
  });

  it("only ticks what the search leaves in view", async () => {
    await startSelecting();
    fireEvent.change(screen.getByLabelText("Search users"), { target: { value: "xiao" } });
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByText("1 users selected")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByLabelText("Search users")).toHaveFocus();
    expect(screen.getByLabelText("Select xiaoming")).toBeChecked();
    expect(screen.getByLabelText("Select lihua")).not.toBeChecked();
  });

  it("clears every tick, also the ones the search hides", async () => {
    await startSelecting();
    fireEvent.click(screen.getByLabelText("Select lihua"));
    fireEvent.click(screen.getByLabelText("Select xiaoming"));
    fireEvent.change(screen.getByLabelText("Search users"), { target: { value: "xiao" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(screen.getByText("0 users selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete selected" })).toBeDisabled();
  });

  it("offers nothing to tick or delete while the list cannot be read, and gives the ticks back after", async () => {
    await startSelecting();
    fireEvent.click(screen.getByLabelText("Select wang"));
    mocks.fetch.mockImplementationOnce(async () => answer(500, {}));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Failed to load users")).toBeInTheDocument();
    for (const name of ["Delete selected", "Select all", "Cancel"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByLabelText("Select wang")).toBeChecked();
    expect(screen.getByText("1 users selected")).toBeInTheDocument();
  });

  it("names the ticked accounts in the order they were ticked", async () => {
    await startSelecting();
    fireEvent.click(screen.getByLabelText("Select wang"));
    fireEvent.click(screen.getByLabelText("Select xiaoming"));
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));

    const confirm = screen.getByRole("alertdialog");
    const names = within(confirm).getAllByRole("listitem").map((item) => item.textContent);
    expect(names).toEqual(["wang", "xiaoming"]);
  });
});
