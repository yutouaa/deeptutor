import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CalendarRuntime from "@/features/calendar/components/CalendarRuntime";
import TaskBoardRuntime from "@/components/tasks/TaskBoardRuntime";
import { rememberShellProfile, resetShellProfileForTests } from "@/lib/shell-profile";

// 学习中心的日历和任务看板，服务端对学生整组拒绝。学生的浏览器就不该去同步它们：
// 否则日历每 30 秒、任务看板在 SSE 失败后每 3 秒各要一个 403。

const mocks = vi.hoisted(() => ({
  startTaskBoardSync: vi.fn(),
  stopTaskBoardSync: vi.fn(),
  startCalendarSync: vi.fn(),
  stopCalendarSync: vi.fn(),
  listOccurrences: vi.fn(),
}));

vi.mock("@/lib/task-board-store", () => ({
  startTaskBoardSync: mocks.startTaskBoardSync,
}));
vi.mock("@/features/calendar/store/calendar-store", () => ({
  startCalendarSync: mocks.startCalendarSync,
  useCalendarRevision: () => 0,
}));
vi.mock("@/features/calendar/transport/api", () => ({
  listOccurrences: mocks.listOccurrences,
}));
vi.mock("@/hooks/useModules", () => ({
  useModules: () => ({ modules: [{ id: "calendar", enabled: true }] }),
}));
vi.mock("@/hooks/useAuthStatus", () => ({
  useAuthStatus: () => ({
    loading: false,
    learningPolicy: null,
    enabled: true,
    authenticated: true,
  }),
}));
vi.mock("@/lib/notifications", () => ({ notify: vi.fn() }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));

function asStudent() {
  rememberShellProfile({ authenticated: true, role: "user", preset: "student" });
}

beforeEach(() => {
  window.localStorage.clear();
  resetShellProfileForTests();
  mocks.startTaskBoardSync.mockReturnValue(mocks.stopTaskBoardSync);
  mocks.startCalendarSync.mockReturnValue(mocks.stopCalendarSync);
  mocks.listOccurrences.mockResolvedValue({ occurrences: [] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
  resetShellProfileForTests();
});

describe("task board sync", () => {
  it("runs for an ordinary account and stops with the page", () => {
    const view = render(
      <TaskBoardRuntime>
        <span>page</span>
      </TaskBoardRuntime>,
    );
    expect(mocks.startTaskBoardSync).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(mocks.stopTaskBoardSync).toHaveBeenCalledTimes(1);
  });

  it("never starts in a student's browser", () => {
    asStudent();
    const view = render(
      <TaskBoardRuntime>
        <span>page</span>
      </TaskBoardRuntime>,
    );
    expect(view.getByText("page")).toBeInTheDocument();
    expect(mocks.startTaskBoardSync).not.toHaveBeenCalled();
  });

  it("stops when the account turns out to be a student after the first paint", () => {
    const view = render(
      <TaskBoardRuntime>
        <span>page</span>
      </TaskBoardRuntime>,
    );
    expect(mocks.startTaskBoardSync).toHaveBeenCalledTimes(1);
    act(() => asStudent());
    expect(mocks.stopTaskBoardSync).toHaveBeenCalledTimes(1);
    view.unmount();
  });
});

describe("calendar reminders", () => {
  it("sync and poll for an ordinary account", async () => {
    render(
      <CalendarRuntime>
        <span>page</span>
      </CalendarRuntime>,
    );
    expect(mocks.startCalendarSync).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mocks.listOccurrences).toHaveBeenCalled());
  });

  it("never start in a student's browser", async () => {
    asStudent();
    const view = render(
      <CalendarRuntime>
        <span>page</span>
      </CalendarRuntime>,
    );
    // Let any effect that was going to fire its first poll do so.
    await act(async () => {
      await Promise.resolve();
    });
    expect(view.getByText("page")).toBeInTheDocument();
    expect(mocks.startCalendarSync).not.toHaveBeenCalled();
    expect(mocks.listOccurrences).not.toHaveBeenCalled();
  });
});
