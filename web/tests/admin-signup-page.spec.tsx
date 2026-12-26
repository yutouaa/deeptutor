import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import SignupAdminPage from "@/features/admin-signup/SignupAdminPage";
import { inviteLink, parsePlanKey, planKey, sellablePlans } from "@/features/admin-signup/model";
import type { TemplateVersion } from "@/features/plans/types";
import { subscribeNotifications } from "@/lib/notifications";

// 后台「学生自助注册」页：三档开关、完全开放时的试用套餐和每日上限、邀请码的创建、撤销和删除。
// 走真实的页面和真实的接口层，只把网络请求换成一台记着状态的假服务器。

const { fill } = vi.hoisted(() => ({
  fill: (key: string, options?: Record<string, string | number>) =>
    options ? key.replace(/\{\{(\w+)\}\}/g, (_m, name) => String(options[name] ?? "")) : key,
}));
vi.mock("react-i18next", () => {
  const value = { t: fill, i18n: { language: "en" } };
  return { useTranslation: () => value };
});

function template(over: Partial<TemplateVersion>): TemplateVersion {
  return {
    template_id: "plan-a",
    version: 1,
    revision: 1,
    kind: "plan",
    name: "月卡",
    enabled: true,
    level: 1,
    total_units: "100",
    weekly_units: "10",
    grant_units: null,
    duration_days: 30,
    models: [],
    price: null,
    currency: "CNY",
    ...over,
  };
}

const TEMPLATES: TemplateVersion[] = [
  template({}),
  template({ template_id: "plan-a", version: 2, name: "月卡" }),
  template({ template_id: "plan-b", name: "年卡", duration_days: 365 }),
  template({ template_id: "plan-c", name: "旧套餐", enabled: false }),
  template({ template_id: "pack", kind: "addon", name: "加油包", level: null }),
];

interface Invite {
  code: string;
  label: string;
  created_at: string;
  expires_at: string | null;
  max_uses: number;
  used: number;
  plan: { template_id: string; version: number; name?: string; problem?: string | null } | null;
  status: "active" | "revoked" | "expired" | "used_up";
  redeemed: Array<{ username: string; at: string }>;
}

const invite = (over: Partial<Invite>): Invite => ({
  code: "AAAA-BBBB-CCCC",
  label: "",
  created_at: "2026-12-10T00:00:00Z",
  expires_at: null,
  max_uses: 1,
  used: 0,
  plan: null,
  status: "active",
  redeemed: [],
  ...over,
});

interface World {
  settings: { mode: string; open_plan: { template_id: string; version: number; name?: string; problem?: string | null } | null; open_daily_limit: number };
  invites: Invite[];
  plansFail?: boolean;
  loadFail?: boolean;
  /** 撤销先卡在这里不答，直到放行。 */
  revokeGate?: Promise<void>;
  revokeFail?: string;
  calls: Array<{ method: string; path: string; body: unknown }>;
}

let world: World;

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function install() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      // 每个请求都会带上 ?dt_workspace=（工作区作用域），与这里要验的路径无关。
      const path = String(input).split("?")[0];
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      world.calls.push({ method, path, body });
      if (path === "/api/auth/signup/admin") {
        if (world.loadFail) return reply(503, { detail: { code: "settings_unreadable", message: "Signup settings could not be read" } });
        return reply(200, { settings: world.settings, invites: world.invites });
      }
      if (path === "/api/plans/admin") {
        if (world.plansFail) return reply(500, { detail: "boom" });
        return reply(200, { templates: TEMPLATES, accounts: [], models: [] });
      }
      if (path === "/api/auth/signup/settings" && method === "PUT") {
        const next = { ...world.settings };
        if (body.mode) next.mode = body.mode;
        if (body.clear_open_plan) next.open_plan = null;
        if (body.open_plan) {
          const found = TEMPLATES.find((t) => t.template_id === body.open_plan.template_id);
          next.open_plan = { ...body.open_plan, name: found?.name };
        }
        if (body.open_daily_limit) next.open_daily_limit = body.open_daily_limit;
        world.settings = next;
        return reply(200, next);
      }
      if (path === "/api/auth/signup/invites" && method === "POST") {
        const found = body.plan ? TEMPLATES.find((t) => t.template_id === body.plan.template_id) : null;
        const made = invite({
          code: "ZZZZ-YYYY-XXXX",
          label: body.label,
          max_uses: body.max_uses,
          plan: body.plan ? { ...body.plan, name: found?.name } : null,
        });
        world.invites = [made, ...world.invites];
        return reply(201, made);
      }
      const revoke = path.match(/^\/api\/auth\/signup\/invites\/([^/]+)\/revoke$/);
      if (revoke && method === "POST") {
        await world.revokeGate;
        if (world.revokeFail) return reply(409, { detail: { code: "invite_conflict", message: world.revokeFail } });
        world.invites = world.invites.map((i) => (i.code === decodeURIComponent(revoke[1]) ? { ...i, status: "revoked" } : i));
        return reply(200, { ok: true });
      }
      const remove = path.match(/^\/api\/auth\/signup\/invites\/([^/]+)$/);
      if (remove && method === "DELETE") {
        world.invites = world.invites.filter((i) => i.code !== decodeURIComponent(remove[1]));
        return reply(200, { ok: true });
      }
      return reply(404, {});
    }),
  );
}

async function mount() {
  await act(async () => {
    render(<SignupAdminPage />);
  });
}

const writes = () => world.calls.filter((call) => call.method !== "GET");

beforeEach(() => {
  world = {
    settings: { mode: "closed", open_plan: null, open_daily_limit: 50 },
    invites: [
      invite({ code: "AAAA-BBBB-CCCC", label: "三班", max_uses: 30, used: 2, plan: { template_id: "plan-a", version: 2, name: "月卡" }, redeemed: [{ username: "xiaoming", at: "x" }, { username: "lihua", at: "x" }] }),
      invite({ code: "DDDD-EEEE-FFFF", status: "revoked" }),
    ],
    calls: [],
  };
  install();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("which plans an invite code can carry", () => {
  it("lists each plan once at its newest version, never an add-on or a disabled plan", () => {
    const plans = sellablePlans(TEMPLATES);
    expect(plans.map((p) => [p.template_id, p.version])).toEqual([
      ["plan-a", 2],
      ["plan-b", 1],
    ]);
  });

  it("round-trips a plan through the option value", () => {
    expect(parsePlanKey(planKey({ template_id: "plan-a", version: 2 }))).toEqual({ template_id: "plan-a", version: 2 });
    expect(parsePlanKey("nonsense")).toBeNull();
    expect(parsePlanKey("plan-a:0")).toBeNull();
  });

  it("builds the link a student opens", () => {
    expect(inviteLink("https://x.example/", "ABCD-EFGH-JKMN")).toBe("https://x.example/register?code=ABCD-EFGH-JKMN");
  });
});

describe("the sign-up page", () => {
  it("shows the switch, with the current mode picked, and every code", async () => {
    await mount();
    const group = await screen.findByRole("radiogroup", { name: "Who can sign up" });
    expect(within(group).getAllByRole("radio")).toHaveLength(3);
    expect(within(group).getByRole("radio", { name: /Closed/ })).toHaveAttribute("aria-checked", "true");

    const rows = await screen.findAllByTestId("invite-row");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("AAAA-BBBB-CCCC")).toBeInTheDocument();
    expect(within(rows[0]).getByText("三班")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Valid")).toBeInTheDocument();
    expect(rows[0]).toHaveTextContent("月卡 · Used 2 of 30 · No expiry");
    expect(rows[0]).toHaveTextContent("Signed up with it: xiaoming、lihua");
    expect(within(rows[1]).getByText("Invite revoked")).toBeInTheDocument();
    // 撤销了的码只能删，不能再复制链接。
    expect(within(rows[1]).queryByRole("button", { name: /Copy invite link/ })).toBeNull();
    expect(within(rows[1]).getByRole("button", { name: "Delete invite code DDDD-EEEE-FFFF" })).toBeInTheDocument();
  });

  it("says which codes cannot open their plan right now, and how to fix it", async () => {
    const plan = { template_id: "plan-a", version: 2, name: "月卡" };
    world.invites = [
      invite({ code: "AAAA-AAAA-AAAA", plan: { ...plan, problem: "pricing_conflict" } }),
      invite({ code: "BBBB-BBBB-BBBB", plan: { ...plan, problem: "template_unavailable" } }),
      invite({ code: "CCCC-CCCC-CCCC", plan: { ...plan, problem: "pricing_unavailable" } }),
      invite({ code: "DDDD-DDDD-DDDD", plan: { ...plan, problem: null } }),
      // 已经不能用的码，套餐开不开得出来无所谓。
      invite({ code: "EEEE-EEEE-EEEE", status: "used_up", plan: { ...plan, problem: "pricing_conflict" } }),
    ];
    await mount();
    const rows = await screen.findAllByTestId("invite-row");
    const problem = (row: HTMLElement) => within(row).queryByTestId("invite-plan-problem")?.textContent ?? null;
    expect(problem(rows[0])).toMatch(/^Prices changed .* save it\.$/);
    expect(problem(rows[1])).toMatch(/switched off/);
    expect(problem(rows[2])).toMatch(/cannot be opened right now/);
    expect(problem(rows[3])).toBeNull();
    expect(problem(rows[4])).toBeNull();
  });

  it("warns when the trial plan cannot be opened", async () => {
    world.settings = {
      mode: "open",
      open_plan: { template_id: "plan-a", version: 2, name: "月卡", problem: "pricing_conflict" },
      open_daily_limit: 50,
    };
    await mount();
    expect(await screen.findByLabelText("Trial plan")).toHaveValue("plan-a:2");
    expect(screen.getByRole("alert")).toHaveTextContent(/Prices changed after this plan was saved/);
  });

  it("saves a switch to invite-code mode at once", async () => {
    await mount();
    fireEvent.click(await screen.findByRole("radio", { name: /Invite code/ }));
    await waitFor(() => expect(world.settings.mode).toBe("invite"));
    expect(writes()).toEqual([{ method: "PUT", path: "/api/auth/signup/settings", body: { mode: "invite" } }]);
    await waitFor(() => expect(screen.getByRole("radio", { name: /Invite code/ })).toHaveAttribute("aria-checked", "true"));
  });

  it("asks before opening sign-up to everyone, and does nothing on cancel", async () => {
    await mount();
    fireEvent.click(await screen.findByRole("radio", { name: /Open to everyone/ }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Open sign-up to everyone?");
    expect(writes()).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(world.settings.mode).toBe("closed");

    fireEvent.click(screen.getByRole("radio", { name: /Open to everyone/ }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Open sign-up" }));
    await waitFor(() => expect(world.settings.mode).toBe("open"));
    // 开放之后才出现试用套餐和每日上限。
    expect(await screen.findByLabelText("Trial plan")).toBeInTheDocument();
    expect(screen.getByLabelText("New accounts per day")).toHaveValue(50);
  });

  it("keeps the trial plan and the daily limit off the page until sign-up is open", async () => {
    await mount();
    await screen.findByRole("radiogroup");
    expect(screen.queryByLabelText("Trial plan")).toBeNull();
  });

  it("saves the trial plan and the daily limit together, and can clear the plan again", async () => {
    world.settings = { mode: "open", open_plan: null, open_daily_limit: 50 };
    await mount();
    const select = await screen.findByLabelText("Trial plan");
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();

    fireEvent.change(select, { target: { value: "plan-b:1" } });
    fireEvent.change(screen.getByLabelText("New accounts per day"), { target: { value: "20" } });
    fireEvent.click(save);
    await waitFor(() => expect(world.settings.open_daily_limit).toBe(20));
    expect(writes().at(-1)?.body).toEqual({ open_daily_limit: 20, open_plan: { template_id: "plan-b", version: 1 } });
    expect(world.settings.open_plan?.name).toBe("年卡");

    fireEvent.change(await screen.findByLabelText("Trial plan"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(world.settings.open_plan).toBeNull());
    expect(writes().at(-1)?.body).toEqual({ open_daily_limit: 20, clear_open_plan: true });
  });

  it("refuses a daily limit that is not a whole number from 1 to 10000, without asking the server", async () => {
    world.settings = { mode: "open", open_plan: null, open_daily_limit: 50 };
    await mount();
    fireEvent.change(await screen.findByLabelText("New accounts per day"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The daily limit must be a whole number from 1 to 10000.");
    expect(writes()).toHaveLength(0);
  });

  it("keeps a trial plan that was since disabled instead of silently dropping it", async () => {
    world.settings = { mode: "open", open_plan: { template_id: "plan-c", version: 1, name: "旧套餐" }, open_daily_limit: 50 };
    await mount();
    const select = (await screen.findByLabelText("Trial plan")) as HTMLSelectElement;
    expect(select.value).toBe("plan-c:1");
    expect(within(select).getByRole("option", { name: "旧套餐" })).toBeInTheDocument();
  });
});

describe("making, revoking and deleting codes", () => {
  it("makes a code that carries a plan and shows the link to send", async () => {
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "New invite code" }));
    const dialog = await screen.findByRole("dialog", { name: "New invite code" });

    fireEvent.change(within(dialog).getByLabelText(/Note for yourself/), { target: { value: "四班" } });
    fireEvent.change(within(dialog).getByLabelText("Plan for the student"), { target: { value: "plan-a:2" } });
    fireEvent.change(within(dialog).getByLabelText("Times it can be used"), { target: { value: "40" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));

    const done = await screen.findByTestId("created-invite");
    expect(writes()).toEqual([
      {
        method: "POST",
        path: "/api/auth/signup/invites",
        body: { label: "四班", max_uses: 40, plan: { template_id: "plan-a", version: 2 } },
      },
    ]);
    expect(within(done).getByLabelText("Invite link")).toHaveValue(
      `${window.location.origin}/register?code=ZZZZ-YYYY-XXXX`,
    );
    expect(within(done).getByLabelText("Invite code")).toHaveValue("ZZZZ-YYYY-XXXX");
    expect(done).toHaveTextContent("get 月卡 right away");
    // 列表已经重新读过。
    await waitFor(() => expect(screen.getAllByTestId("invite-row")).toHaveLength(3));
  });

  it("makes a code with no plan, and says the student will wait for one", async () => {
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "New invite code" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
    const done = await screen.findByTestId("created-invite");
    expect(done).toHaveTextContent("have no plan until you open one for them");
    expect(writes()[0].body).toEqual({ label: "", max_uses: 1 });
  });

  it("will not send a use count that is not a whole number from 1 to 10000", async () => {
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "New invite code" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Times it can be used"), { target: { value: "0" } });
    // 浏览器自己的 min/max 提示会先拦住按钮；这里直接提交表单，验页面自己的那道检查。
    fireEvent.submit(document.getElementById("create-invite-form") as HTMLFormElement);
    expect(await within(dialog).findByText("Uses must be a whole number from 1 to 10000.")).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it("revokes a code only after a confirmation", async () => {
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Revoke invite code AAAA-BBBB-CCCC" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Revoke this invite code?");
    expect(writes()).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole("button", { name: "Revoke code" }));
    await waitFor(() =>
      expect(writes()).toEqual([{ method: "POST", path: "/api/auth/signup/invites/AAAA-BBBB-CCCC/revoke", body: undefined }]),
    );
    await waitFor(() => expect(screen.getAllByText("Invite revoked")).toHaveLength(2));
  });

  it("keeps the question open, marked as running, until the list shows the change", async () => {
    let release: () => void = () => undefined;
    world.revokeGate = new Promise((resolve) => { release = resolve; });
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Revoke invite code AAAA-BBBB-CCCC" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Revoke code" }));
    const running = await screen.findByRole("button", { name: "Working on it…" });
    expect(running).toBeDisabled();
    fireEvent.click(running);
    expect(writes()).toHaveLength(1);

    release();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.getAllByText("Invite revoked")).toHaveLength(2);
  });

  it("says why a code could not be revoked, on the page and as a toast for someone further down", async () => {
    const toasts: string[] = [];
    const stop = subscribeNotifications((toast) => toasts.push(`${toast.tone}: ${toast.message}`));
    try {
      world.revokeFail = "That code is already gone";
      await mount();
      fireEvent.click(await screen.findByRole("button", { name: "Revoke invite code AAAA-BBBB-CCCC" }));
      fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Revoke code" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("That code is already gone");
      expect(toasts).toEqual(["error: That code is already gone"]);
      expect(screen.queryByRole("alertdialog")).toBeNull();
    } finally {
      stop();
    }
  });

  it("deletes a spent code after a confirmation", async () => {
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Delete invite code DDDD-EEEE-FFFF" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(writes()).toEqual([{ method: "DELETE", path: "/api/auth/signup/invites/DDDD-EEEE-FFFF", body: undefined }]),
    );
    await waitFor(() => expect(screen.getAllByTestId("invite-row")).toHaveLength(1));
  });

  it("says so when there are no codes", async () => {
    world.invites = [];
    await mount();
    expect(await screen.findByText("No invite codes yet")).toBeInTheDocument();
  });
});

describe("when something cannot be loaded", () => {
  it("still shows the switch when only the plan list fails, and offers no plans", async () => {
    world.plansFail = true;
    await mount();
    expect(await screen.findByText(/plan list could not be loaded/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "New invite code" }));
    const select = await screen.findByLabelText("Plan for the student");
    expect(within(select).getAllByRole("option")).toHaveLength(1);
  });

  it("shows the server's words when the settings cannot be read", async () => {
    world.loadFail = true;
    await mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("Signup settings could not be read");
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });
});
