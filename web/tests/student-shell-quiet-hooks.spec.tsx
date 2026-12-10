import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

// A student's chat page has no workspaces, skills, MCP servers or connected
// agents. These hooks take `enabled = false` there so the page does not ask the
// server for lists it would only refuse (a 403 per page load).

vi.mock("@/lib/recovery-principal", () => ({
  RECOVERY_PRINCIPAL_CHANGED: "test-principal-changed",
  recoveryPrincipal: () => "user:test",
  updateRecoveryPrincipal: vi.fn(),
}));
vi.mock("@/lib/session-events", () => ({
  subscribeSessionChanges: () => () => {},
}));

const listWorkspaces = vi.fn();
const getWorkspaceResources = vi.fn();
const listSubagentConnections = vi.fn();

vi.mock("@/lib/workspaces-api", () => ({
  listWorkspaces: (...args: unknown[]) => listWorkspaces(...args),
  getWorkspaceResources: (...args: unknown[]) => getWorkspaceResources(...args),
}));
vi.mock("@/lib/subagents-api", () => ({
  listSubagentConnections: (...args: unknown[]) => listSubagentConnections(...args),
}));

afterEach(() => {
  cleanup();
  listWorkspaces.mockReset();
  getWorkspaceResources.mockReset();
  listSubagentConnections.mockReset();
  vi.resetModules();
});

test("the workspace list is not requested when it is switched off", async () => {
  listWorkspaces.mockResolvedValue([]);
  const { useChatWorkspaces } = await import("@/hooks/useChatWorkspaces");

  const off = renderHook(() => useChatWorkspaces(false));
  expect(off.result.current).toEqual({ workspaces: [], error: "" });
  off.unmount();
  expect(listWorkspaces).not.toHaveBeenCalled();

  const on = renderHook(() => useChatWorkspaces());
  await waitFor(() => expect(listWorkspaces).toHaveBeenCalledTimes(1));
  on.unmount();
});

test("the skill and MCP catalog is not requested when it is switched off", async () => {
  getWorkspaceResources.mockResolvedValue({ skills: [{ id: "s", label: "S" }], mcp: [] });
  const { useComposerResources } = await import("@/hooks/useComposerResources");

  const off = renderHook(() => useComposerResources(null, [], false));
  expect(off.result.current).toEqual({ skills: [], mcp: [] });
  off.unmount();
  expect(getWorkspaceResources).not.toHaveBeenCalled();

  const on = renderHook(() => useComposerResources(null, []));
  await waitFor(() => expect(getWorkspaceResources).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(on.result.current.skills).toHaveLength(1));
  on.unmount();
});

test("connected agents are not looked up when it is switched off", async () => {
  listSubagentConnections.mockResolvedValue([{ name: "helper", agent_kind: "codex" }]);
  const { useConnectedAgentKinds } = await import("@/hooks/useConnectedAgentKinds");

  const off = renderHook(() => useConnectedAgentKinds(false));
  expect(off.result.current).toEqual({});
  off.unmount();
  expect(listSubagentConnections).not.toHaveBeenCalled();

  const on = renderHook(() => useConnectedAgentKinds());
  await waitFor(() => expect(on.result.current).toEqual({ helper: "codex" }));
  expect(listSubagentConnections).toHaveBeenCalledTimes(1);
  on.unmount();
});
