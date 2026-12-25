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

/** 管理员页一次读到的东西；站点地址那几项默认「没有」。 */
type Page = Omit<WechatAdminView, "public_url" | "effective_public_url" | "public_url_source"> &
  Partial<WechatAdminView>;

function blank(page: Page): WechatAdminView {
  return { public_url: "", effective_public_url: "", public_url_source: "", ...page };
}

function serve(page: Page, refuse?: { status: number; code: string }) {
  const view = blank(page);
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (refuse) return answer(refuse.status, { detail: { code: refuse.code } });
    if (url === "/api/wechat/admin" && method === "GET") return answer(200, view);
    if (url === "/api/wechat/admin/public-url" && method === "PUT") {
      const address = String(JSON.parse(String(init?.body)).url);
      if (address && !/^https?:\/\/[^/]+$/.test(address)) {
        return answer(422, { detail: { code: "bad_public_url" } });
      }
      view.public_url = address;
      view.effective_public_url = address;
      view.public_url_source = address ? "setting" : "";
      return answer(200, {
        public_url: view.public_url,
        effective_public_url: view.effective_public_url,
        public_url_source: view.public_url_source,
      });
    }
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
  it("lists every bot with its student, role and where it is stuck, the ones that need someone first", async () => {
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

    // 要重新扫码的最先，其次还在等的（同一档保持服务器给的顺序），正常的在最后
    const rows = screen.getAllByTestId("wechat-admin-row");
    expect(rows).toHaveLength(4);
    expect(within(rows[0]).getByText("lihua")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Needs a new scan")).toBeInTheDocument();
    // 原始的错误码前面带一句话，管理员看得出这是最近一次出的问题
    expect(within(rows[0]).getByText("Last problem: session_expired")).toBeInTheDocument();
    expect(within(rows[0]).queryByText("No messages yet")).toBeNull();
    // 手机上时间前面带一句话，宽屏上只有时间（两个都在页面里，由样式二选一）
    expect(within(rows[0]).getByText(/^Last message .*2026/)).toBeInTheDocument();
    expect(within(rows[1]).getByText("xiaoming")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Parent's bot")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Mom")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Waiting for the parent to agree")).toBeInTheDocument();
    expect(within(rows[2]).getByText("lihua")).toBeInTheDocument();
    expect(within(rows[2]).getByText("Waiting to pair")).toBeInTheDocument();
    expect(within(rows[3]).getByText("xiaoming")).toBeInTheDocument();
    expect(within(rows[3]).getByText("Student's bot")).toBeInTheDocument();
    expect(within(rows[3]).getByText("Connected")).toBeInTheDocument();
    expect(within(rows[3]).getByText("No messages yet")).toBeInTheDocument();
  });

  it("shows the switch as it is and flips it on the server", async () => {
    const view: Page = { enabled: false, bots: [] };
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
    const status = screen.getByTestId("wechat-gateway-status");
    expect(status).toHaveTextContent("Gateway running");
    expect(status).toHaveTextContent("Bots connected: 3");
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
    const view: Page = { enabled: false, bots: [] };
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

    // 每一行的按钮都叫「断开连接」，读屏软件靠名字分清是谁的
    fireEvent.click(
      within(screen.getAllByTestId("wechat-admin-row")[0]).getByRole("button", {
        name: "Disconnect: xiaoming Student's bot",
      }),
    );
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

  it("tells the two parents of one student apart for a screen reader", async () => {
    serve({
      enabled: true,
      bots: [
        row({ id: "p1", role: "parent", label: "Mom", username: "xiaoming" }),
        row({ id: "p2", role: "parent", label: "Dad", username: "xiaoming" }),
      ],
    });
    await mount();
    expect(screen.getByRole("button", { name: "Disconnect: xiaoming Parent's bot Mom" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Disconnect: xiaoming Parent's bot Dad" })).toBeInTheDocument();
  });

  it("says so when the page could not be loaded", async () => {
    serve({ enabled: true, bots: [] }, { status: 503, code: "storage" });
    await mount();
    expect(screen.getByRole("alert")).toHaveTextContent("The server could not read or save the WeChat connections.");
    expect(screen.queryByRole("switch")).toBeNull();
  });
  it("warns that parents get no web link while the feature is on and no address is set", async () => {
    serve({ enabled: true, bots: [] });
    await mount();
    expect(screen.getByTestId("wechat-site-address-status")).toHaveTextContent(
      "No address yet. Parents who connect will not get the web link, only the bot's reports.",
    );
  });

  it("does not nag about the address while the feature is off", async () => {
    serve({ enabled: false, bots: [] });
    await mount();
    expect(screen.getByTestId("wechat-site-address-status")).toHaveTextContent("No address set.");
  });

  it("saves the address and says which address the parent links are built on", async () => {
    serve({ enabled: true, bots: [] });
    await mount();
    const input = screen.getByTestId("wechat-site-address");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    fireEvent.change(input, { target: { value: " https://study.example.com " } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(sent("PUT", /\/admin\/public-url$/)).toEqual([{ url: "https://study.example.com" }]);
    expect(input).toHaveValue("https://study.example.com");
    expect(screen.getByTestId("wechat-site-address-status")).toHaveTextContent(
      "Parent links are built on https://study.example.com.",
    );
    expect(screen.getByText("Saved")).toHaveAttribute("role", "status");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("explains a refused address instead of saving it", async () => {
    serve({ enabled: true, bots: [] });
    await mount();
    fireEvent.change(screen.getByTestId("wechat-site-address"), {
      target: { value: "https://study.example.com/parent" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("The address must look like https://study.example.com");
    expect(screen.getByTestId("wechat-site-address-status")).toHaveTextContent("No address yet.");
  });

  it("fills in the address of the page the admin is looking at", async () => {
    serve({ enabled: true, bots: [] });
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Use this page's address" }));
    expect(screen.getByTestId("wechat-site-address")).toHaveValue(window.location.origin);
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("says when the address comes from the server settings", async () => {
    serve({
      enabled: true,
      bots: [],
      effective_public_url: "https://from-env.example.com",
      public_url_source: "env",
    });
    await mount();
    expect(screen.getByTestId("wechat-site-address")).toHaveValue("");
    expect(screen.getByTestId("wechat-site-address-status")).toHaveTextContent(
      "Parent links are built on https://from-env.example.com, taken from the server settings.",
    );
  });

});
