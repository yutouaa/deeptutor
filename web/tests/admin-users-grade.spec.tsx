import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AdminUsersPage from "@/app/(admin)/admin/users/page";

// 管理员在用户页给学生填年级：新建时选填，列表里随时改。走真实的页面和真实的 admin-api，
// 只把网络换成假服务器，请求的路径和内容一并验证。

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
vi.mock("@/i18n/init", () => ({ ensureLanguage: mocks.ensureLanguage }));

const { fill, i18n } = vi.hoisted(() => {
  const fill = (key: string, options?: Record<string, string | number>) =>
    options ? key.replace(/\{\{(\w+)\}\}/g, (_match, name) => String(options[name] ?? "")) : key;
  return { fill, i18n: { language: "en", t: fill, getFixedT: () => fill } };
});
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: fill, i18n }) }));

const ACCOUNTS = [
  { id: "u1", username: "xiaoming", role: "user", created_at: "2026-12-01T00:00:00Z", preset: "student", grade: 8 },
  { id: "u2", username: "lihua", role: "user", created_at: "2026-12-02T00:00:00Z", preset: "student", grade: null },
  { id: "u3", username: "wang", role: "user", created_at: "2026-12-03T00:00:00Z", preset: "standard" },
];

function answer(status: number, body: unknown) {
  return { ok: status < 400, status, headers: new Headers(), json: async () => body };
}

function serve({ refuseGrade }: { refuseGrade?: boolean } = {}) {
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (url === "/api/auth/users" && method === "GET") return answer(200, ACCOUNTS);
    if (/\/grade$/.test(url) && method === "PUT") {
      return refuseGrade ? answer(404, { detail: "Student not found" }) : answer(200, { ok: true });
    }
    if (url === "/api/auth/users" && method === "POST") {
      return answer(201, { user_id: "u9", username: "new", role: "user", is_admin: false, preset: "student" });
    }
    return answer(404, {});
  });
}

const sent = (route: RegExp, method: string) =>
  mocks.fetch.mock.calls
    .filter(([url, init]) => route.test(String(url)) && init?.method === method)
    .map(([url, init]) => ({ url: String(url), body: JSON.parse(String(init.body)) }));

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
  mocks.ensureLanguage.mockReset();
  mocks.ensureLanguage.mockResolvedValue(undefined);
  serve();
});
afterEach(cleanup);

describe("the grade of a student in the users list", () => {
  it("shows the stored grade for a student and no select for other accounts", async () => {
    await mount();
    expect((screen.getByLabelText("Grade of xiaoming") as HTMLSelectElement).value).toBe("8");
    expect((screen.getByLabelText("Grade of lihua") as HTMLSelectElement).value).toBe("");
    expect(screen.queryByLabelText("Grade of wang")).toBeNull();
  });

  it("saves a new grade the moment it is picked", async () => {
    await mount();
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Grade of lihua"), { target: { value: "10" } });
    });
    expect(sent(/\/users\/lihua\/grade$/, "PUT").map((call) => call.body)).toEqual([{ grade: 10 }]);
    expect((screen.getByLabelText("Grade of lihua") as HTMLSelectElement).value).toBe("10");
  });

  it("clears a grade with the first option", async () => {
    await mount();
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Grade of xiaoming"), { target: { value: "" } });
    });
    expect(sent(/\/users\/xiaoming\/grade$/, "PUT").map((call) => call.body)).toEqual([{ grade: null }]);
  });

  it("puts the old grade back and says so when the server refuses", async () => {
    serve({ refuseGrade: true });
    await mount();
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Grade of xiaoming"), { target: { value: "9" } });
    });
    await waitFor(() =>
      expect((screen.getByLabelText("Grade of xiaoming") as HTMLSelectElement).value).toBe("8"),
    );
    expect(screen.getByRole("alert").textContent).toContain("Student not found");
  });
});

describe("grades changed faster than the server answers", () => {
  /** 每个保存请求先不答；`settle(第几个, 成不成)`。 */
  function holdSaves() {
    const waiting: Array<(ok: boolean) => void> = [];
    mocks.fetch.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method !== "PUT") return Promise.resolve(answer(200, ACCOUNTS));
      return new Promise((resolve) =>
        waiting.push((ok) => resolve(ok ? answer(200, { ok: true }) : answer(500, { detail: "disk full" }))),
      );
    });
    return (index: number, ok: boolean) => act(async () => waiting[index](ok));
  }
  const field = () => screen.getByLabelText("Grade of lihua") as HTMLSelectElement;
  const pick = (value: string) => fireEvent.change(field(), { target: { value } });

  it("goes back to what the server has when all of them fail", async () => {
    const settle = holdSaves();
    await mount();
    pick("1");
    pick("2");
    await settle(0, false);
    expect(field().value).toBe("2");
    await settle(1, false);
    expect(field().value).toBe("");
  });

  it("keeps the later grade that was saved when the earlier request fails", async () => {
    const settle = holdSaves();
    await mount();
    pick("1");
    pick("2");
    await settle(1, true);
    await settle(0, false);
    expect(field().value).toBe("2");
  });
});

describe("the grade when adding a student", () => {
  async function openDialog() {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: /Add user/ }));
    return screen.getByRole("dialog");
  }

  it("sends the chosen grade with a new student", async () => {
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/Username/), { target: { value: "new" } });
    fireEvent.change(within(dialog).getByLabelText(/Password/), { target: { value: "long-enough-1" } });
    fireEvent.change(within(dialog).getByLabelText(/Grade/), { target: { value: "7" } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
    });
    const posted = sent(/\/api\/auth\/users$/, "POST");
    expect(posted).toHaveLength(1);
    expect(posted[0].body).toEqual({ username: "new", password: "long-enough-1", preset: "student", grade: 7 });
  });

  it("leaves the grade out when none is picked, and hides the field for other presets", async () => {
    const dialog = await openDialog();
    expect(within(dialog).getByLabelText(/Grade/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Standard" }));
    expect(within(dialog).queryByLabelText(/Grade/)).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Student" }));
    fireEvent.change(within(dialog).getByLabelText(/Username/), { target: { value: "new" } });
    fireEvent.change(within(dialog).getByLabelText(/Password/), { target: { value: "long-enough-1" } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
    });
    expect(sent(/\/api\/auth\/users$/, "POST")[0].body).toEqual({
      username: "new",
      password: "long-enough-1",
      preset: "student",
    });
  });
});
