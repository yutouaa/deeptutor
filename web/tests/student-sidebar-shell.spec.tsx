import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { StudentSidebarShell } from "@/features/student-shell/StudentSidebarShell";
import type { SessionSummary } from "@/lib/session-api";

const mocks = vi.hoisted(() => ({
  pathname: "/chat",
  close: vi.fn(),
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
vi.mock("@/lib/auth", () => ({ fetchAuthStatus: async () => null }));
vi.mock("@/components/auth/LogoutButton", () => ({ LogoutButton: () => null }));
vi.mock("@/features/student-shell/QuotaCard", () => ({ QuotaCard: () => null }));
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
