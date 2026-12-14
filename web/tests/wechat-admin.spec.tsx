import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminWechat } from "@/features/wechat/AdminWechat";
import type { WechatAdminBot, WechatAdminView } from "@/lib/wechat-api";

// 管理员页：总开关和每个学生名下机器人的一览。真实组件加真实的 wechat-api，网络换成假服务器。

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  apiFetch: (...args: unknown[]) => mocks.fetch(...args),
  apiUrl: (path: string) => path,
}));

const { fill, i18n } = vi.hoisted(() => {
  const fill = (key: string, options?: Record<string, string | number>) =>
    options ? key.replace(/\{\{(\w+)\}\}/g, (_match, name) => String(options[name] ?? "")) : key;
  return { fill, i18n: { language: "en", t: fill } };
});

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: fill, i18n }),
}));

function row(partial: Partial<WechatAdminBot> = {}): WechatAdminBot {
  return {
    id: "b1",
    role: "student",
    label: "",
    state: "active",
    bound_at: null,
    activated_at: null,
    last_active_at: null,
    consent_at: null,
    error: "",
    tier: 1,
    student_id: "u_1",
    username: "xiaoming",
    ...partial,
  };
}

function answer(status: number, body: unknown) {
  return { ok: status < 400, status, headers: new Headers(), json: async () => body };
}

function serve(view: WechatAdminView, refuse?: { status: number; code: string }) {
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (refuse) return answer(refuse.status, { detail: { code: refuse.code } });
    if (url === "/api/wechat/admin" && method === "GET") return answer(200, view);
    if (url === "/api/wechat/admin/enabled" && method === "PUT") {
      view.enabled = JSON.parse(String(init?.body)).enabled;
      return answer(200, { enabled: view.enabled });
    }
    const removal = /^\/api\/wechat\/admin\/bots\/(.+)$/.exec(url);
    if (removal && method === "DELETE") {
      view.bots = view.bots.filter((item) => item.id !== removal[1]);
      return answer(200, { ok: true });
    }
    return answer(404, {});
  });
}

function sent(method: string, route: RegExp) {
  return mocks.fetch.mock.calls
    .filter(([url, init]) => route.test(String(url)) && (init?.method ?? "GET") === method)
    .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : undefined));
}

async function mount() {
  await act(async () => {
    render(<AdminWechat />);
  });
}

beforeEach(() => mocks.fetch.mockReset());
afterEach(() => cleanup());

describe("the WeChat admin page", () => {
  it("lists every bot with its student, role and where it is stuck", async () => {
    serve({
      enabled: true,
      bots: [
        row(),
        row({ id: "b2", role: "parent", label: "Mom", state: "pending", username: "xiaoming" }),
        row({ id: "b3", username: "lihua", state: "needs_rescan", error: "session_expired", last_active_at: "2026-12-14T08:30:00Z" }),
        row({ id: "b4", username: "lihua", state: "pending" }),
      ],
    });
    await mount();

    const rows = screen.getAllByTestId("wechat-admin-row");
    expect(rows).toHaveLength(4);
    expect(within(rows[0]).getByText("xiaoming")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Student's bot")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Connected")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Never")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Parent's bot")).toBeInTheDocument();
    expect(within(rows[1]).getByText(/Mom/)).toBeInTheDocument();
    expect(within(rows[1]).getByText("Waiting for the parent to agree")).toBeInTheDocument();
    expect(within(rows[2]).getByText("Needs a new scan")).toBeInTheDocument();
    expect(within(rows[2]).getByText("session_expired")).toBeInTheDocument();
    expect(within(rows[2]).queryByText("Never")).toBeNull();
    expect(within(rows[3]).getByText("Waiting for the pairing number")).toBeInTheDocument();
  });

  it("shows the switch as it is and flips it on the server", async () => {
    const view: WechatAdminView = { enabled: false, bots: [] };
    serve(view);
    await mount();

    const toggle = screen.getByRole("switch", { name: "Allow WeChat connections" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("No WeChat connections yet.")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(toggle);
    });
    expect(sent("PUT", /\/admin\/enabled$/)).toEqual([{ enabled: true }]);
    expect(screen.getByRole("switch", { name: "Allow WeChat connections" })).toHaveAttribute("aria-checked", "true");
  });

  it("says whether the gateway is working while the switch is on", async () => {
    serve({
      enabled: true,
      bots: [],
      gateway: { alive: true, running: 3, seen_ago_s: 4 },
    });
    await mount();
    expect(screen.getByTestId("wechat-gateway-status")).toHaveTextContent(
      "Gateway running. Bots connected: 3",
    );
  });

  it("warns when the switch is on but nothing in the background is answering", async () => {
    serve({ enabled: true, bots: [], gateway: { alive: false, running: 0, seen_ago_s: null } });
    await mount();
    expect(screen.getByTestId("wechat-gateway-status")).toHaveTextContent(
      "The gateway is not responding.",
    );
  });

  it("still warns when an older server sends no gateway status at all", async () => {
    serve({ enabled: true, bots: [] });
    await mount();
    expect(screen.getByTestId("wechat-gateway-status")).toHaveTextContent(
      "The gateway is not responding.",
    );
  });

  it("shows no gateway line while the switch is off", async () => {
    serve({ enabled: false, bots: [], gateway: { alive: false, running: 0, seen_ago_s: null } });
    await mount();
    expect(screen.queryByTestId("wechat-gateway-status")).toBeNull();
  });

  it("says when the switch could not be changed and leaves it as it was", async () => {
    const view: WechatAdminView = { enabled: false, bots: [] };
    serve(view);
    await mount();
    const normal = mocks.fetch.getMockImplementation()!;
    mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === "PUT" ? answer(503, { detail: { code: "storage" } }) : normal(url, init),
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: "Allow WeChat connections" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("The server could not read or save the WeChat connections.");
    expect(screen.getByRole("switch", { name: "Allow WeChat connections" })).toHaveAttribute("aria-checked", "false");
  });

  it("disconnects a bot only after a confirmation, then reloads the list", async () => {
    serve({ enabled: true, bots: [row(), row({ id: "b2", username: "lihua" })] });
    await mount();

    fireEvent.click(within(screen.getAllByTestId("wechat-admin-row")[0]).getByRole("button", { name: "Disconnect" }));
    const dialog = screen.getByRole("alertdialog");
    expect(sent("DELETE", /\/admin\/bots\//)).toHaveLength(0);

    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    });
    expect(sent("DELETE", /\/admin\/bots\/b1$/)).toHaveLength(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    const rows = screen.getAllByTestId("wechat-admin-row");
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByText("lihua")).toBeInTheDocument();
  });

  it("says so when the page could not be loaded", async () => {
    serve({ enabled: true, bots: [] }, { status: 503, code: "storage" });
    await mount();
    expect(screen.getByRole("alert")).toHaveTextContent("The server could not read or save the WeChat connections.");
    expect(screen.queryByRole("switch")).toBeNull();
  });
});
