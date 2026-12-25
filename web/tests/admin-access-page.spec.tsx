import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AdminAccessPage from "@/app/(admin)/admin/access/page";

// 授权页：学生的权限由账号类型在服务端定死，所以学生那一栏只放说明和去处，不放勾选框；
// 其他类型的账号照旧显示授权编辑器。四个编辑器本身有各自的测试，这里换成占位。

const mocks = vi.hoisted(() => ({
  listUsers: vi.fn(),
  search: new URLSearchParams(),
  push: vi.fn(),
}));

vi.mock("@/lib/admin-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin-api")>()),
  listUsers: () => mocks.listUsers(),
}));

vi.mock("next/navigation", () => {
  const router = { push: mocks.push, replace: vi.fn() };
  return { useRouter: () => router, useSearchParams: () => mocks.search };
});

vi.mock("@/features/multi-user/components/GrantEditor", () => ({
  GrantEditor: ({ userId, onDirtyChange }: { userId: string; onDirtyChange?: (dirty: boolean) => void }) => {
    const [draft, setDraft] = useState("");
    return (
      <>
        <div data-testid="grant-editor">{userId}</div>
        <input
          aria-label="grant draft"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            onDirtyChange?.(true);
          }}
        />
      </>
    );
  },
}));
vi.mock("@/features/multi-user/components/BookPermissionEditor", () => ({
  BookPermissionEditor: () => <div data-testid="book-editor" />,
}));
vi.mock("@/features/multi-user/components/GuardianRelationshipsEditor", () => ({
  GuardianRelationshipsEditor: () => <div data-testid="guardian-editor" />,
}));
vi.mock("@/features/multi-user/components/LearnerProfileEditor", () => ({
  LearnerProfileEditor: () => <div data-testid="profile-editor" />,
}));

// `t` must be the same function on every render: the page reloads its list when it changes.
const { t } = vi.hoisted(() => ({ t: (key: string) => key }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t }),
}));

const USERS = [
  { id: "a1", username: "admin", role: "admin", created_at: "2026-12-01T00:00:00Z", preset: "standard" },
  { id: "u1", username: "xiaoming", role: "user", created_at: "2026-12-01T00:00:00Z", preset: "student" },
  { id: "u2", username: "teacher1", role: "user", created_at: "2026-12-02T00:00:00Z", preset: "standard" },
  { id: "u3", username: "reader", role: "user", created_at: "2026-12-03T00:00:00Z", preset: "learner" },
];

async function mount() {
  await act(async () => {
    render(<AdminAccessPage />);
  });
  await screen.findByRole("heading", { name: "xiaoming" });
}

beforeEach(() => {
  mocks.search = new URLSearchParams();
  mocks.listUsers.mockReset().mockResolvedValue(USERS);
});

afterEach(() => cleanup());

describe("the authorization page", () => {
  it("lists the non-administrator accounts and names each one's account type", async () => {
    await mount();

    const list = screen.getByRole("button", { name: /xiaoming/ }).parentElement as HTMLElement;
    const entries = within(list).getAllByRole("button");
    expect(entries.map((button) => button.textContent)).toEqual([
      "xiaomingStudent",
      "teacher1Standard",
      "readerLearner",
    ]);
    expect(screen.queryByRole("button", { name: /^admin/ })).toBeNull();
  });

  it("explains a student's access instead of offering editors that would change nothing", async () => {
    await mount();

    const note = screen.getByTestId("student-access-note");
    expect(note.textContent).toContain("A student's access is fixed by the account type");
    expect(within(note).getByRole("link", { name: "Plan details" }).getAttribute("href")).toBe("/admin/plans?account=u1");
    expect(within(note).getByRole("link", { name: "Manage students" }).getAttribute("href")).toBe("/admin/users");
    expect(screen.queryByTestId("grant-editor")).toBeNull();
    expect(screen.queryByTestId("book-editor")).toBeNull();
    expect(screen.queryByTestId("guardian-editor")).toBeNull();
    expect(screen.queryByTestId("profile-editor")).toBeNull();
  });

  it("still shows the editors for an account that is not a student", async () => {
    await mount();

    fireEvent.click(screen.getByRole("button", { name: /teacher1/ }));

    expect(screen.getByRole("heading", { name: "teacher1" })).toBeTruthy();
    expect(screen.getByTestId("grant-editor").textContent).toBe("u2");
    expect(screen.getByTestId("book-editor")).toBeTruthy();
    expect(screen.getByTestId("guardian-editor")).toBeTruthy();
    expect(screen.getByTestId("profile-editor")).toBeTruthy();
    expect(screen.queryByTestId("student-access-note")).toBeNull();
  });

  it("marks the selected account and opens the one named in the address", async () => {
    mocks.search = new URLSearchParams("user=u3");
    await act(async () => {
      render(<AdminAccessPage />);
    });
    await screen.findByRole("heading", { name: "reader" });

    expect(screen.getByRole("button", { name: /reader/ }).getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("button", { name: /xiaoming/ }).getAttribute("aria-current")).toBeNull();
    expect(screen.queryByTestId("student-access-note")).toBeNull();
  });

  it("keeps the list on screen while it reads it again, and starts the editors over once it has", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: /teacher1/ }));
    fireEvent.change(screen.getByLabelText("grant draft"), { target: { value: "half-done" } });

    let answer: (users: unknown) => void = () => undefined;
    mocks.listUsers.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    // Unsaved work: the refresh asks first.
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Discard" }));

    expect(screen.queryByText("Loading users…")).toBeNull();
    const list = screen.getByRole("button", { name: /teacher1/ });
    expect(screen.getByRole("heading", { name: "teacher1" })).toBeTruthy();
    // Nothing can be edited until the list is back: the editors are replaced then.
    expect(list.closest("[inert]")).not.toBeNull();

    await act(async () => answer(USERS));
    expect(screen.getByRole("button", { name: /teacher1/ })).toBe(list);
    expect(list.closest("[inert]")).toBeNull();
    // What was discarded is really gone, not just forgotten by the "unsaved" flag.
    expect((screen.getByLabelText("grant draft") as HTMLInputElement).value).toBe("");
  });

  it("drops discarded edits even when the refresh fails", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: /teacher1/ }));
    fireEvent.change(screen.getByLabelText("grant draft"), { target: { value: "half-done" } });
    mocks.listUsers.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await act(async () => void fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Discard" })));

    expect(screen.getByRole("alert").textContent).toContain("Failed to load users");
    expect((screen.getByLabelText("grant draft") as HTMLInputElement).value).toBe("");
  });

  it("says so when there are no accounts to edit", async () => {
    mocks.listUsers.mockResolvedValue([USERS[0]]);
    await act(async () => {
      render(<AdminAccessPage />);
    });

    expect(await screen.findByText("No student users yet")).toBeTruthy();
  });
});
