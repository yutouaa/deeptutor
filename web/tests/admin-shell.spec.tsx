import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminShell } from "@/components/admin/AdminShell";

// 管理员壳：手机上侧栏变成顶栏，但 DOM 只有一套（一个导航地标、八个入口），
// 当前所在的栏目用 aria-current 标出来，非管理员和未登录的人进不去。

const mocks = vi.hoisted(() => ({
  pathname: "/admin",
  replace: vi.fn(),
  status: vi.fn(),
}));

vi.mock("next/navigation", () => {
  const router = { replace: mocks.replace };
  return { usePathname: () => mocks.pathname, useRouter: () => router };
});

vi.mock("@/lib/auth", () => ({ fetchAuthStatus: () => mocks.status() }));

vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt }: { alt: string }) => <img alt={alt} />,
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

async function mount(pathname: string) {
  mocks.pathname = pathname;
  await act(async () => {
    render(
      <AdminShell>
        <p>page body</p>
      </AdminShell>,
    );
  });
}

beforeEach(() => {
  mocks.replace.mockReset();
  mocks.status.mockReset().mockResolvedValue({ authenticated: true, role: "admin", username: "admin" });
});

afterEach(() => cleanup());

describe("the admin shell", () => {
  it("has one navigation landmark with the nine admin sections and the page body", async () => {
    await mount("/admin");

    const navs = screen.getAllByRole("navigation");
    expect(navs).toHaveLength(1);
    expect(navs[0].getAttribute("aria-label")).toBe("Admin navigation");
    expect(within(navs[0]).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/admin",
      "/admin/data",
      "/admin/users",
      "/admin/signup",
      "/admin/access",
      "/admin/plans",
      "/admin/experience",
      "/admin/wechat",
      "/admin/server",
    ]);
    expect(screen.getByText("page body")).toBeTruthy();
    // The way back to the learning area is always reachable, on a phone too.
    expect(screen.getByRole("link", { name: "Back to learning" }).getAttribute("href")).toBe("/");
  });

  it("marks only the current section, and the overview only on its own page", async () => {
    await mount("/admin/users");

    const current = screen.getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page");
    expect(current.map((link) => link.getAttribute("href"))).toEqual(["/admin/users"]);
  });

  it("keeps a section marked on its sub pages", async () => {
    await mount("/admin/plans/anything");

    const current = screen.getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page");
    expect(current.map((link) => link.getAttribute("href"))).toEqual(["/admin/plans"]);
  });

  it("marks the overview on /admin and nothing else", async () => {
    await mount("/admin");

    const current = screen.getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page");
    expect(current.map((link) => link.getAttribute("href"))).toEqual(["/admin"]);
  });

  it("turns a signed-in non-administrator away", async () => {
    mocks.status.mockResolvedValue({ authenticated: true, role: "user", username: "xiaoming" });
    await mount("/admin");

    expect(screen.getByText("Only the administrator can access this workspace.")).toBeTruthy();
    expect(screen.queryByText("page body")).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("sends someone who is not signed in to the login page and back", async () => {
    mocks.status.mockResolvedValue({ authenticated: false });
    await mount("/admin/access");

    expect(mocks.replace).toHaveBeenCalledWith("/login?next=%2Fadmin%2Faccess");
    expect(screen.queryByText("page body")).toBeNull();
  });
});
