import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { StudentSidebarShell } from "@/features/student-shell/StudentSidebarShell";
import type { SessionSummary } from "@/lib/session-api";

const mocks = vi.hoisted(() => ({
  pathname: "/chat",
  close: vi.fn(),
  device: "desktop" as "mobile" | "tablet" | "desktop",
  collapsed: false,
  setCollapsed: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, onClick, prefetch: _prefetch, ...rest }: Record<string, unknown>) => (
    <a
      href={String(href)}
      onClick={(event) => {
        event.preventDefault();
        (onClick as ((e: unknown) => void) | undefined)?.(event);
      }}
      {...rest}
    />
  ),
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/components/layout/AppShell", () => ({
  useSidebarDrawer: () => ({ open: true, close: mocks.close }),
}));
vi.mock("@/hooks/useDevice", () => ({
  useDevice: () => ({
    device: mocks.device,
    isMobile: mocks.device === "mobile",
    isTablet: mocks.device === "tablet",
    isDesktop: mocks.device === "desktop",
    isCompact: mocks.device !== "desktop",
  }),
}));
vi.mock("@/context/AppShellContext", () => ({
  useAppShell: () => ({
    sidebarCollapsed: mocks.collapsed,
    setSidebarCollapsed: mocks.setCollapsed,
  }),
}));
vi.mock("@/lib/auth", () => ({ fetchAuthStatus: async () => null }));
vi.mock("@/components/auth/LogoutButton", () => ({ LogoutButton: () => null }));
vi.mock("@/features/student-shell/QuotaCard", () => ({
  QuotaProvider: ({ children }: { children: ReactNode }) => children,
  QuotaCard: () => null,
  QuotaMini: ({ onOpen }: { onOpen: () => void }) => <button onClick={onOpen}>quota</button>,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));

const chat = (id: string, title: string) =>
  ({ session_id: id, title, updated_at: 1, created_at: 1, preferences: {} }) as unknown as SessionSummary;

const chats = [chat("s1", "Fractions"), chat("s2", "Photosynthesis")];

function shell(extra: Partial<Parameters<typeof StudentSidebarShell>[0]> = {}) {
  return (
    <StudentSidebarShell
      sessions={chats}
      onSelectSession={vi.fn()}
      onRenameSession={vi.fn()}
      onDeleteSession={vi.fn()}
      {...(extra as object)}
    />
  );
}

beforeEach(() => {
  mocks.pathname = "/chat";
  mocks.close.mockReset();
  mocks.device = "desktop";
  mocks.collapsed = false;
  mocks.setCollapsed.mockReset();
});
afterEach(cleanup);

const mistakes = () => screen.getByRole("link", { name: /Mistake book/ });

it("lights up what was tapped and leaves the drawer to close with the new page", async () => {
  const onSelectSession = vi.fn();
  const { rerender } = render(shell({ onSelectSession }));

  fireEvent.click(mistakes());
  expect(mistakes()).toHaveClass("bg-[var(--accent)]");
  expect(mocks.close).not.toHaveBeenCalled();

  mocks.pathname = "/mistakes";
  rerender(shell({ onSelectSession }));
  expect(mistakes()).toHaveClass("bg-[var(--accent)]");

  await act(async () => {
    fireEvent.click(screen.getByText("Photosynthesis"));
  });
  expect(onSelectSession).toHaveBeenCalledWith("s2");
  expect(mistakes()).not.toHaveClass("bg-[var(--accent)]");
  expect(screen.getByText("Photosynthesis")).toHaveClass("dt-breathing-text");

  mocks.pathname = "/chat/s2";
  rerender(shell({ onSelectSession, activeSessionId: "s2" }));
  expect(screen.getByText("Photosynthesis")).not.toHaveClass("dt-breathing-text");
});

it("stops waiting for a page the student no longer wants", async () => {
  mocks.pathname = "/chat/s1";
  render(shell({ activeSessionId: "s1" }));
  const tap = (title: string) => act(async () => void fireEvent.click(screen.getByText(title)));

  await tap("Photosynthesis");
  expect(screen.getByText("Photosynthesis")).toHaveClass("dt-breathing-text");
  // Back to the chat already on screen: no page change will come to clear it.
  await tap("Fractions");
  expect(screen.getByText("Photosynthesis")).not.toHaveClass("dt-breathing-text");
  expect(mocks.close).toHaveBeenCalledTimes(1);

  fireEvent.click(mistakes());
  expect(mistakes()).toHaveClass("bg-[var(--accent)]");
  fireEvent.click(screen.getByRole("button", { name: /Q&A/ }));
  expect(mistakes()).not.toHaveClass("bg-[var(--accent)]");
});

it("closes the drawer at once when the tapped page is already open", () => {
  mocks.pathname = "/mistakes";
  render(shell());
  fireEvent.click(mistakes());
  expect(mocks.close).toHaveBeenCalledTimes(1);
});

it("says the chats could not be read instead of claiming there are none", () => {
  const onRetrySessions = vi.fn();
  render(shell({ sessions: [], sessionsFailed: true, onRetrySessions }));
  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent("Your chats could not be loaded. They are still there.");
  fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
  expect(onRetrySessions).toHaveBeenCalledTimes(1);
});

const rail = () => screen.queryByTestId("student-rail");
/** The full sidebar, whether or not it is on screen. */
const panel = () => screen.getByText("Fractions").closest("aside") as HTMLElement;

it("keeps the phone drawer as it was: the whole sidebar, no rail, nothing to collapse", () => {
  mocks.device = "mobile";
  render(shell());
  expect(rail()).toBeNull();
  expect(panel()).not.toHaveAttribute("inert");
  expect(screen.queryByRole("button", { name: "Collapse sidebar" })).toBeNull();
});

it("gives an upright tablet a rail, and slides the full sidebar over the page on demand", () => {
  mocks.device = "tablet";
  const { rerender } = render(shell());
  expect(panel()).toHaveAttribute("inert");

  // 历史记录、额度和展开按钮都打开同一个完整的侧栏。
  for (const name of ["Expand sidebar", "History", "quota"]) {
    fireEvent.click(within(rail()!).getByRole("button", { name }));
    expect(panel()).not.toHaveAttribute("inert");
    expect(rail()).toHaveAttribute("inert");
    fireEvent.click(within(panel()).getByRole("button", { name: "Collapse sidebar" }));
    expect(panel()).toHaveAttribute("inert");
  }

  fireEvent.click(within(rail()!).getByRole("button", { name: "History" }));
  fireEvent.keyDown(window, { key: "Escape" });
  expect(panel()).toHaveAttribute("inert");

  // 选了一条历史：等新页面出来才收。
  fireEvent.click(within(rail()!).getByRole("button", { name: "History" }));
  fireEvent.click(screen.getByText("Photosynthesis"));
  expect(panel()).not.toHaveAttribute("inert");
  mocks.pathname = "/chat/s2";
  rerender(shell({ activeSessionId: "s2" }));
  expect(panel()).toHaveAttribute("inert");

  // 打开这一下是临时的，不改电脑上「收起侧栏」的选择。
  expect(mocks.setCollapsed).not.toHaveBeenCalled();
});

it("does not come back open after the tablet was turned on its side and back", () => {
  mocks.device = "tablet";
  const { rerender } = render(shell());
  fireEvent.click(within(rail()!).getByRole("button", { name: "History" }));

  mocks.device = "desktop";
  rerender(shell());
  expect(rail()).toBeNull();
  expect(panel()).not.toHaveAttribute("inert");

  mocks.device = "tablet";
  rerender(shell());
  expect(panel()).toHaveAttribute("inert");
});

it("starts a mode from the rail and marks the open page there", () => {
  mocks.device = "tablet";
  mocks.pathname = "/mistakes";
  const onStartMode = vi.fn();
  render(shell({ onStartMode }));
  const book = within(rail()!).getByRole("link", { name: "Mistake book" });
  expect(book).toHaveAttribute("aria-current", "page");
  fireEvent.click(within(rail()!).getByRole("button", { name: "Solve a problem" }));
  expect(onStartMode).toHaveBeenCalledWith("deep_solve");
});

it("lets a wide screen fold the sidebar into the same rail and remembers it", () => {
  const { rerender } = render(shell());
  expect(rail()).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
  expect(mocks.setCollapsed).toHaveBeenLastCalledWith(true);

  mocks.collapsed = true;
  rerender(shell());
  expect(screen.queryByText("Fractions")).toBeNull();
  fireEvent.click(within(rail()!).getByRole("button", { name: "Expand sidebar" }));
  expect(mocks.setCollapsed).toHaveBeenLastCalledWith(false);
});

it("takes the keyboard focus along when the sidebar opens and closes", () => {
  mocks.device = "tablet";
  const { rerender } = render(shell());
  const expand = () => within(rail()!).getByRole("button", { name: "Expand sidebar" });
  act(() => expand().focus());
  fireEvent.click(expand(), { detail: 0 });
  expect(within(panel()).getByRole("button", { name: "Collapse sidebar" })).toHaveFocus();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(expand()).toHaveFocus();

  // 手指点的不动焦点，不然每次打开都会弹出「收起侧栏」的提示。
  act(() => expand().blur());
  fireEvent.click(expand(), { detail: 1 });
  expect(document.body).toHaveFocus();

  mocks.device = "desktop";
  rerender(shell());
  fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }), { detail: 0 });
  mocks.collapsed = true;
  rerender(shell());
  expect(expand()).toHaveFocus();
});
