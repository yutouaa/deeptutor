import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CapabilityAccessProvider } from "@/components/access/CapabilityAccessContext";
import { RequireCapability } from "@/components/access/RequireCapability";

const mocks = vi.hoisted(() => ({ status: vi.fn(), options: vi.fn() }));
vi.mock("@/lib/auth", () => ({ fetchAuthStatus: mocks.status }));
vi.mock("@/lib/llm-options", () => ({ listLLMOptions: mocks.options }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const student = (user_id: string) => ({
  enabled: true,
  authenticated: true,
  role: "user",
  username: user_id,
  user_id,
});
const usable = { options: [{ profile_id: "plan", model_id: "tutor" }], active: null };

async function open() {
  await act(async () => {
    render(
      <CapabilityAccessProvider>
        <RequireCapability capability="llm">
          <p>the conversation</p>
        </RequireCapability>
      </CapabilityAccessProvider>,
    );
  });
}

async function comeBack() {
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
}

beforeEach(() => {
  mocks.status.mockReset().mockResolvedValue(student("ming"));
  mocks.options.mockReset().mockResolvedValue(usable);
});
afterEach(cleanup);

it("waits quietly for the first answer instead of showing the lock", async () => {
  mocks.status.mockReturnValue(new Promise(() => {}));
  await open();
  expect(screen.getByText("Loading...")).toBeInTheDocument();
  expect(screen.queryByText("the conversation")).toBeNull();
});

it("stays closed when the first check fails", async () => {
  mocks.status.mockResolvedValue(null);
  await open();
  expect(screen.queryByText("the conversation")).toBeNull();
  expect(screen.queryByText("Loading...")).toBeNull();
});

it("keeps the page when a phone comes back before its network does", async () => {
  await open();
  expect(screen.getByText("the conversation")).toBeInTheDocument();

  mocks.status.mockResolvedValue(null);
  await comeBack();
  expect(screen.getByText("the conversation")).toBeInTheDocument();

  mocks.status.mockResolvedValue(student("ming"));
  mocks.options.mockRejectedValue(new Error("offline"));
  await comeBack();
  expect(screen.getByText("the conversation")).toBeInTheDocument();
});

it("closes when the grant is gone", async () => {
  await open();
  mocks.options.mockResolvedValue({ options: [], active: null });
  await comeBack();
  expect(screen.queryByText("the conversation")).toBeNull();
});

it("closes when the server answers with a refusal", async () => {
  await open();
  mocks.options.mockRejectedValue(Object.assign(new Error("Failed to load"), { status: 403 }));
  await comeBack();
  expect(screen.queryByText("the conversation")).toBeNull();
});

it("closes when someone else is signed in and their access cannot be read", async () => {
  await open();
  mocks.status.mockResolvedValue(student("hong"));
  mocks.options.mockRejectedValue(new Error("offline"));
  await comeBack();
  expect(screen.queryByText("the conversation")).toBeNull();

  // A later failure must not bring the first account's answer back.
  mocks.status.mockResolvedValue(null);
  await comeBack();
  expect(screen.queryByText("the conversation")).toBeNull();
});

it("closes when the sign-in itself is over", async () => {
  await open();
  mocks.status.mockResolvedValue({ enabled: true, authenticated: false });
  mocks.options.mockRejectedValue(new Error("401"));
  await comeBack();
  expect(screen.queryByText("the conversation")).toBeNull();
});
