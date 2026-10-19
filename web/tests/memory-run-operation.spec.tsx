import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useMemoryRun } from "@/components/memory/useMemoryRun";
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), userId: "student", lost: false, operationId: "" }));
vi.mock("@/hooks/useAuthStatus", () => ({ useAuthStatus: () => ({ enabled: true, authenticated: true, isAdmin: false, loading: false, statusAvailable: true, userId: mocks.userId }) }));
vi.mock("@/features/plans/MyPlanSection", () => ({ usePlanAdmission: () => ({ allowed: true, reload: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ apiUrl: (path: string) => path, apiFetch: mocks.fetch }));
beforeEach(() => {
  mocks.userId = "student"; mocks.lost = false; mocks.operationId = "";
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === "/api/memory/runs/start") {
      mocks.operationId = JSON.parse(String(init?.body)).operation_id;
      if (mocks.lost) throw new TypeError("lost response");
    }
    if (url.includes("runs?")) return new Response(JSON.stringify({ runs: [] }));
    if (url.endsWith("/events?since=0")) return new Response("");
    return new Response(JSON.stringify({ id: mocks.operationId, layer: "L2", key: "doc", mode: "update", status: "done", undo_count: 0 }));
  });
});
it("start uses an operation ID, and a transport failure stays unknown until the original run is queried", async () => {
  mocks.lost = true;
  const hook = renderHook(() => useMemoryRun("L2", "doc"));
  await waitFor(() => expect(mocks.fetch).toHaveBeenCalled());
  await act(async () => { await hook.result.current.start({ mode: "update", llmSelection: { profile_id: "profile", model_id: "model" } }); });
  expect(hook.result.current.status).toBe("queued");
  expect(hook.result.current.operationId).toBe(mocks.operationId);
  expect(localStorage.getItem("dt:memory:active-run:L2:student:doc")).toBe(mocks.operationId);
  await act(async () => { await hook.result.current.start({ mode: "update", llmSelection: { profile_id: "profile", model_id: "model" } }); });
  expect(mocks.fetch.mock.calls.filter(([url]) => url === "/api/memory/runs/start")).toHaveLength(1);
  await act(async () => { hook.result.current.confirm(); });
  await waitFor(() => expect(hook.result.current.status).toBe("done"));
  expect(mocks.fetch.mock.calls.filter(([url]) => url === "/api/memory/runs/start")).toHaveLength(1);
});
it("refresh restores the original run with GET only and isolates another account", async () => {
  mocks.operationId = "original-id";
  localStorage.setItem("dt:memory:active-run:L2:student:doc", "original-id");
  const hook = renderHook(() => useMemoryRun("L2", "doc"));
  await waitFor(() => expect(hook.result.current.status).toBe("done"));
  expect(mocks.fetch.mock.calls.some(([url]) => url === "/api/memory/runs/start")).toBe(false);
  hook.unmount(); mocks.fetch.mockClear(); mocks.userId = "other-student";
  renderHook(() => useMemoryRun("L2", "doc"));
  await waitFor(() => expect(mocks.fetch).toHaveBeenCalled());
  expect(mocks.fetch.mock.calls.some(([url]) => String(url).includes("original-id"))).toBe(false);
});

