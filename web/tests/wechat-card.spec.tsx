import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudentWechatCard } from "@/features/wechat/StudentWechatCard";
import type { WechatBindPoll, WechatBot, WechatOverview } from "@/lib/wechat-api";

// 学生账号页里的微信卡片：走真实的组件和真实的 wechat-api，只把网络请求换成一个假服务器，
// 这样请求的路径和内容也一并验证。轮询的间隔用假计时器推进。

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

const SVG = '<svg viewBox="0 0 10 10"><path d="M0 0h10v10H0z"/></svg>';
const QR_URL = "https://liteapp.weixin.qq.com/q/abc";

function bot(partial: Partial<WechatBot> = {}): WechatBot {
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
    ...partial,
  };
}

function overview(partial: Partial<WechatOverview> = {}): WechatOverview {
  return { enabled: true, bots: [], max_parent_bots: 2, guardian_confirmation_needed: true, ...partial };
}

function poll(status: WechatBindPoll["status"], rest: Partial<WechatBindPoll> = {}): WechatBindPoll {
  return { status, ...rest };
}

interface World {
  overview: WechatOverview;
  /** 「扫了没有」依次给的答案，最后一个一直重复。 */
  polls: WechatBindPoll[];
  /** 设了就让申请二维码这一步按它回答。 */
  begin?: { status: number; body: unknown };
  /** 设了就让概览这一步按它回答。 */
  me?: { status: number; body: unknown };
  /** 设了就让「扫了没有」这一步直接断网这么多次。 */
  pollOutages: number;
  qrSvg: string;
  sessions: number;
  /** 微信那边确认连接时，服务器这边多出来的机器人。 */
  onConnected?: (world: World) => void;
}

function newWorld(partial: Partial<World> = {}): World {
  return { overview: overview(), polls: [poll("waiting")], pollOutages: 0, qrSvg: SVG, sessions: 0, ...partial };
}

function answer(status: number, body: unknown) {
  return { ok: status < 400, status, headers: new Headers(), json: async () => body };
}

function serve(world: World) {
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (url === "/api/wechat/me") {
      return world.me ? answer(world.me.status, world.me.body) : answer(200, world.overview);
    }
    if (url === "/api/wechat/bind" && method === "POST") {
      if (world.begin) return answer(world.begin.status, world.begin.body);
      world.sessions += 1;
      return answer(200, {
        session_id: `s${world.sessions}`,
        role: body.role,
        qr_url: QR_URL,
        qr_svg: world.qrSvg,
        expires_at: "2026-12-14T12:00:00Z",
        pair_code: "",
      });
    }
    if (/^\/api\/wechat\/bind\/s\d+$/.test(url) && method === "GET") {
      if (world.pollOutages > 0) {
        world.pollOutages -= 1;
        throw new TypeError("network down");
      }
      const next = world.polls.length > 1 ? world.polls.shift()! : world.polls[0];
      if (next.status === "connected") world.onConnected?.(world);
      return answer(200, next);
    }
    if (/^\/api\/wechat\/bind\/s\d+\/verify$/.test(url) && method === "POST") return answer(200, { ok: true });
    if (/^\/api\/wechat\/bind\/s\d+$/.test(url) && method === "DELETE") return answer(200, { ok: true });
    const removal = /^\/api\/wechat\/bots\/(.+)$/.exec(url);
    if (removal && method === "DELETE") {
      world.overview.bots = world.overview.bots.filter((item) => item.id !== removal[1]);
      return answer(200, { ok: true });
    }
    return answer(404, {});
  });
}

/** 页面发给某条路由的请求体。 */
function sent(method: string, route: RegExp) {
  return mocks.fetch.mock.calls
    .filter(([url, init]) => route.test(String(url)) && (init?.method ?? "GET") === method)
    .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : undefined));
}

/** 让承诺链跑完，并把假计时器推进 `ms` 毫秒。 */
async function flush(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function mount(world: World) {
  serve(world);
  await act(async () => {
    render(<StudentWechatCard />);
  });
  await flush();
}

const connectButton = () => screen.getByRole("button", { name: "Connect my WeChat" });
const tick = () => screen.getByRole("checkbox", { name: /I am 18 or older/ });

async function connectAsStudent() {
  fireEvent.click(tick());
  fireEvent.click(connectButton());
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.fetch.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("when the card shows", () => {
  it("is not there while the switch is off", async () => {
    await mount(newWorld({ overview: overview({ enabled: false }) }));
    expect(screen.queryByTestId("wechat-card")).toBeNull();
  });

  it("is not there when the server refuses the account", async () => {
    await mount(newWorld({ me: { status: 403, body: { detail: { code: "not_student" } } } }));
    expect(screen.queryByTestId("wechat-card")).toBeNull();
  });

  it("is there once the switch is on, with both sections and the honest note", async () => {
    await mount(newWorld());
    expect(screen.getByTestId("wechat-card")).toBeInTheDocument();
    expect(screen.getByText("My WeChat")).toBeInTheDocument();
    expect(screen.getByText("My parent's WeChat")).toBeInTheDocument();
    expect(
      screen.getByText("WeChat can change or stop this feature at any time. The website always works."),
    ).toBeInTheDocument();
  });
});

describe("connecting the student's own WeChat", () => {
  it("asks for the guardian tick first and sends it with the request", async () => {
    const world = newWorld();
    await mount(world);
    expect(connectButton()).toBeDisabled();

    fireEvent.click(tick());
    expect(connectButton()).toBeEnabled();
    fireEvent.click(connectButton());
    await flush();

    expect(sent("POST", /\/api\/wechat\/bind$/)).toEqual([
      { role: "student", label: "", replace_bot_id: "", guardian_confirmed: true },
    ]);
  });

  it("does not ask again when a parent has already agreed", async () => {
    const world = newWorld({ overview: overview({ guardian_confirmation_needed: false }) });
    await mount(world);
    expect(screen.queryByRole("checkbox", { name: /I am 18 or older/ })).toBeNull();

    fireEvent.click(connectButton());
    await flush();
    expect(sent("POST", /\/api\/wechat\/bind$/)[0]).toMatchObject({ role: "student", guardian_confirmed: false });
  });

  it("draws the code, follows the scan and ends on the pairing number", async () => {
    const world = newWorld({
      polls: [poll("waiting"), poll("scanned"), poll("connected")],
      onConnected: (current) => {
        current.overview.bots = [bot({ state: "pending", pair_code: "4821" })];
      },
    });
    await mount(world);
    await connectAsStudent();

    expect(screen.getByRole("img", { name: "WeChat QR code" })).toBeInTheDocument();
    expect(screen.getByText("Waiting for a scan…")).toBeInTheDocument();
    expect(screen.getByText("Scan this QR code with your own WeChat. It works for a few minutes.")).toBeInTheDocument();
    expect(screen.getByText("On the same phone? Take a screenshot, then in WeChat choose Scan and pick it from the album.")).toBeInTheDocument();

    await flush(1000);
    expect(screen.getByText("Scanned — confirm on your phone.")).toBeInTheDocument();
    expect(screen.queryByText("Waiting for a scan…")).toBeNull();

    await flush(1000);
    expect(screen.queryByTestId("wechat-bind-panel")).toBeNull();
    expect(screen.getByTestId("wechat-pair-code")).toHaveTextContent("4821");
    expect(screen.getByText("Last step: open the ClawBot chat in WeChat and send it this number.")).toBeInTheDocument();
  });

  it("asks for the verification code WeChat shows and sends it", async () => {
    const world = newWorld({
      polls: [poll("need_verifycode"), poll("connected")],
      onConnected: (current) => {
        current.overview.bots = [bot({ state: "pending", pair_code: "1234" })];
      },
    });
    await mount(world);
    await connectAsStudent();

    const field = screen.getByLabelText("Verification code");
    expect(screen.getByRole("button", { name: "Send code" })).toBeDisabled();
    fireEvent.change(field, { target: { value: " 123456 " } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await flush();

    expect(sent("POST", /\/verify$/)).toEqual([{ code: "123456" }]);
    await flush(0);
    expect(screen.getByTestId("wechat-pair-code")).toHaveTextContent("1234");
  });

  it("says so when the code just sent was not the right one", async () => {
    const world = newWorld({ polls: [poll("need_verifycode"), poll("need_verifycode")] });
    await mount(world);
    await connectAsStudent();
    expect(screen.queryByText("That code did not work. Check the number on the phone and try again.")).toBeNull();

    fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await flush();

    expect(screen.getByText("That code did not work. Check the number on the phone and try again.")).toBeInTheDocument();
  });

  it("offers a new code when the first one ran out", async () => {
    const world = newWorld({ polls: [poll("expired")] });
    await mount(world);
    await connectAsStudent();
    expect(screen.getByText("This QR code has expired.")).toBeInTheDocument();

    world.polls = [poll("waiting")];
    fireEvent.click(screen.getByRole("button", { name: "Show a new QR code" }));
    await flush();

    expect(sent("POST", /\/api\/wechat\/bind$/)).toHaveLength(2);
    expect(screen.getByRole("img", { name: "WeChat QR code" })).toBeInTheDocument();
    // 过期的会话服务器已经清掉了，不必再发一次取消
    expect(sent("DELETE", /\/api\/wechat\/bind\//)).toHaveLength(0);
  });

  it.each([
    ["owner_in_use", "This WeChat account is already used for another connection here. Use a different WeChat account."],
    ["disabled", "WeChat connections are turned off right now."],
    ["getupdates-rejected", "Something went wrong. Please try again."],
  ])("says why a finished scan failed (%s)", async (code, text) => {
    const world = newWorld({ polls: [poll("failed", { error: code })] });
    await mount(world);
    await connectAsStudent();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
  });

  it("tells a WeChat account that is already connected, and does not offer to retry", async () => {
    const world = newWorld({ polls: [poll("already_bound")] });
    await mount(world);
    await connectAsStudent();
    expect(
      screen.getByText(
        "This WeChat account is already connected here. Disconnect the old connection first if you want to connect again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show a new QR code" })).toBeNull();
  });

  it("stops offering codes after too many wrong verification codes", async () => {
    const world = newWorld({ polls: [poll("blocked")] });
    await mount(world);
    await connectAsStudent();
    expect(screen.getByText("Too many wrong verification codes. Wait a while, then try again.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show a new QR code" })).toBeNull();
  });

  it.each([
    [403, { detail: { code: "disabled" } }, "WeChat connections are turned off right now."],
    [429, { detail: { code: "too_many" } }, "Too many attempts. Please try again in an hour."],
    [502, { detail: { code: "wechat_unreachable", error: "network-error" } }, "Could not reach WeChat. Please try again in a moment."],
    [503, { detail: { code: "storage" } }, "The server could not read or save the WeChat connections. Please tell your administrator."],
    [500, "<html>proxy error</html>", "Something went wrong. Please try again."],
  ])("shows the reason when asking for a code is refused (%s)", async (status, body, text) => {
    const world = newWorld({ begin: { status, body } });
    await mount(world);
    await connectAsStudent();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(screen.queryByTestId("wechat-bind-panel")).toBeNull();
  });

  it("shows the link when the server could not draw the code, and never draws a scripted image", async () => {
    const world = newWorld({ qrSvg: "" });
    await mount(world);
    await connectAsStudent();
    expect(screen.queryByRole("img", { name: "WeChat QR code" })).toBeNull();
    expect(screen.getByText(QR_URL)).toBeInTheDocument();
    cleanup();

    const scripted = newWorld({ qrSvg: '<svg><script>alert(1)</script></svg>' });
    await mount(scripted);
    await connectAsStudent();
    expect(screen.queryByRole("img", { name: "WeChat QR code" })).toBeNull();
    expect(screen.getByText(QR_URL)).toBeInTheDocument();
  });

  it("cancels the code on the server when the student closes the panel", async () => {
    const world = newWorld();
    await mount(world);
    await connectAsStudent();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await flush();
    expect(screen.queryByTestId("wechat-bind-panel")).toBeNull();
    expect(sent("DELETE", /\/api\/wechat\/bind\/s1$/)).toHaveLength(1);
  });

  it("gives up with a plain message after the connection to the server keeps failing", async () => {
    const world = newWorld({ pollOutages: 5 });
    await mount(world);
    await connectAsStudent();
    for (let attempt = 0; attempt < 4; attempt += 1) await flush(3000);
    expect(screen.getByRole("alert")).toHaveTextContent("Could not reach the server. Check your connection and try again.");
  });

  it("keeps waiting through a short network outage", async () => {
    const world = newWorld({ pollOutages: 2 });
    await mount(world);
    await connectAsStudent();
    await flush(3000);
    await flush(3000);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("img", { name: "WeChat QR code" })).toBeInTheDocument();
  });
});

describe("the student bot after it is connected", () => {
  it("shows the pairing number while it waits, and notices when the pairing is done", async () => {
    const world = newWorld({ overview: overview({ bots: [bot({ state: "pending", pair_code: "7305" })] }) });
    await mount(world);
    expect(screen.getByTestId("wechat-pair-code")).toHaveTextContent("7305");
    expect(screen.getByText("The number works for 10 minutes and only you can see it.")).toBeInTheDocument();

    world.overview = overview({ bots: [bot({ state: "active" })], guardian_confirmation_needed: false });
    await flush(5000);
    expect(screen.queryByTestId("wechat-pair-code")).toBeNull();
    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(screen.getByText("In WeChat, send /帮助 to see what the bot can do.")).toBeInTheDocument();
  });

  it("can be scanned again after the login expired, without ticking the box again", async () => {
    const world = newWorld({ overview: overview({ bots: [bot({ state: "needs_rescan" })] }) });
    await mount(world);
    expect(screen.getByRole("alert")).toHaveTextContent("The connection has expired. Scan the QR code again to continue.");
    expect(screen.queryByRole("checkbox")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Scan again" }));
    await flush();
    expect(sent("POST", /\/api\/wechat\/bind$/)).toEqual([
      { role: "student", label: "", replace_bot_id: "b1", guardian_confirmed: false },
    ]);
    expect(screen.getByRole("img", { name: "WeChat QR code" })).toBeInTheDocument();
  });

  it("is disconnected only after a confirmation", async () => {
    const world = newWorld({ overview: overview({ bots: [bot({ last_active_at: "2026-12-14T08:30:00Z" })] }) });
    await mount(world);
    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(screen.getByText(/^Last message .*2026/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    const dialog = screen.getByRole("alertdialog");
    expect(
      within(dialog).getByText("The bot stops answering. You can connect again at any time. WeChat may still list it until you remove it there."),
    ).toBeInTheDocument();
    expect(sent("DELETE", /\/api\/wechat\/bots\//)).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    await flush();
    expect(sent("DELETE", /\/api\/wechat\/bots\/b1$/)).toHaveLength(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(connectButton()).toBeInTheDocument();
  });

  it("keeps the dialog open and says so when disconnecting fails", async () => {
    const world = newWorld({ overview: overview({ bots: [bot()] }) });
    await mount(world);
    serve(world);
    const normal = mocks.fetch.getMockImplementation()!;
    mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === "DELETE" ? answer(404, { detail: { code: "unknown_bot" } }) : normal(url, init),
    );

    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Disconnect" }));
    await flush();
    expect(within(screen.getByRole("alertdialog")).getByRole("alert")).toHaveTextContent(
      "That connection no longer exists. Refresh the page.",
    );
  });
});

describe("the parents' bots", () => {
  it("adds a parent under the name the student typed", async () => {
    const world = newWorld({ overview: overview({ guardian_confirmation_needed: false }) });
    await mount(world);

    fireEvent.change(screen.getByLabelText("Name for this parent"), { target: { value: " 妈妈 " } });
    fireEvent.click(screen.getByRole("button", { name: "Add a parent" }));
    await flush();

    expect(sent("POST", /\/api\/wechat\/bind$/)).toEqual([
      { role: "parent", label: "妈妈", replace_bot_id: "", guardian_confirmed: false },
    ]);
    expect(
      screen.getByText("Ask your parent to scan this QR code with their own WeChat. It works for a few minutes."),
    ).toBeInTheDocument();
    // 这时学生自己那一栏不受影响
    expect(screen.queryByText("On the same phone? Take a screenshot, then in WeChat choose Scan and pick it from the album.")).toBeNull();
  });

  it("says what each parent still has to do", async () => {
    const world = newWorld({
      overview: overview({
        bots: [
          bot({ id: "p1", role: "parent", label: "Mom", state: "pending" }),
          bot({ id: "p2", role: "parent", label: "", state: "needs_rescan" }),
        ],
      }),
    });
    await mount(world);
    const rows = screen.getAllByTestId("wechat-parent");
    expect(within(rows[0]).getByText("Mom")).toBeInTheDocument();
    expect(
      within(rows[0]).getByText("Your parent now needs to say hello to the bot in WeChat, then reply 同意 (agree) when it asks."),
    ).toBeInTheDocument();
    expect(within(rows[1]).getByText("Parent")).toBeInTheDocument();
    expect(within(rows[1]).getByRole("alert")).toHaveTextContent("The connection has expired.");

    // 两个名额都占了：不再给「添加」表单，改说明上限
    expect(screen.queryByRole("button", { name: "Add a parent" })).toBeNull();
    expect(screen.getByText("You can connect up to 2 parents.")).toBeInTheDocument();

    fireEvent.click(within(rows[1]).getByRole("button", { name: "Scan again" }));
    await flush();
    expect(sent("POST", /\/api\/wechat\/bind$/)).toEqual([
      { role: "parent", label: "", replace_bot_id: "p2", guardian_confirmed: false },
    ]);
  });

  it("explains in the confirmation what disconnecting a parent means", async () => {
    const world = newWorld({
      overview: overview({ bots: [bot({ id: "p1", role: "parent", label: "Dad", state: "active" })] }),
    });
    await mount(world);
    fireEvent.click(
      within(screen.getByTestId("wechat-parent")).getByRole("button", { name: "Disconnect: Dad" }),
    );
    expect(
      within(screen.getByRole("alertdialog")).getByText(
        "The bot stops sending reports to this parent. They can connect again at any time with a new scan. WeChat may still list it until they remove it there.",
      ),
    ).toBeInTheDocument();
  });
});

describe("asking for a code", () => {
  /** 正在转圈的按钮（`Button` 的 loading 会带上 aria-busy）。 */
  const spinning = () =>
    screen
      .getAllByRole("button")
      .filter((button) => button.getAttribute("aria-busy") === "true")
      .map((button) => button.textContent);

  async function mountSlow(bots: WechatBot[] = []) {
    const world = newWorld({ overview: overview({ guardian_confirmation_needed: false, bots }) });
    await mount(world);
    const normal = mocks.fetch.getMockImplementation()!;
    mocks.fetch.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === "POST" ? new Promise(() => undefined) : normal(url, init),
    );
  }

  it.each(["Connect my WeChat", "Add a parent"])("spins only the button that was tapped (%s)", async (name) => {
    await mountSlow();
    fireEvent.click(screen.getByRole("button", { name }));
    await flush();
    expect(spinning()).toEqual([name]);
    // 另一个先不能点：同一时间只有一次扫码。
    expect(connectButton()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add a parent" })).toBeDisabled();
  });

  it("does not spin “Add a parent” when one parent scans again", async () => {
    await mountSlow([bot({ id: "p1", role: "parent", label: "Mom", state: "needs_rescan" })]);
    fireEvent.click(screen.getByRole("button", { name: "Scan again" }));
    await flush();
    expect(spinning()).toEqual(["Scan again"]);
  });
});

describe("leaving the page and coming back", () => {
  // 手机上学生是切到微信里去扫码、发数字的：回来时页面应当已经是最新的状态。
  function setVisibility(state: "visible" | "hidden") {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    document.dispatchEvent(new Event("visibilitychange"));
  }
  const reads = () => sent("GET", /\/api\/wechat\/me$/).length;

  afterEach(() => setVisibility("visible"));

  it("stops polling in the background and refreshes the moment the student is back", async () => {
    const world = newWorld({ overview: overview({ bots: [bot({ state: "pending", pair_code: "7305" })] }) });
    await mount(world);
    expect(reads()).toBe(1);

    setVisibility("hidden");
    await flush(30_000);
    expect(reads()).toBe(1);

    // 学生在微信里把数字发过去了
    world.overview = overview({ bots: [bot({ state: "active" })], guardian_confirmation_needed: false });
    setVisibility("visible");
    await flush();
    expect(reads()).toBe(2);
    expect(screen.queryByTestId("wechat-pair-code")).toBeNull();
    expect(screen.getByText("Connected")).toBeInTheDocument();
  });

  it("does not refresh again when the student only glanced away", async () => {
    await mount(newWorld({ overview: overview({ bots: [bot()] }) }));
    setVisibility("hidden");
    await flush(2000);
    setVisibility("visible");
    await flush();
    expect(reads()).toBe(1);
  });

  it("refreshes after a long absence even when nothing was waiting", async () => {
    const world = newWorld({ overview: overview({ bots: [bot()] }) });
    await mount(world);
    setVisibility("hidden");
    await flush(60_000);
    expect(reads()).toBe(1);

    world.overview = overview({ bots: [bot({ state: "needs_rescan" })] });
    setVisibility("visible");
    await flush();
    expect(reads()).toBe(2);
    expect(screen.getByRole("alert")).toHaveTextContent("The connection has expired.");
  });
});
