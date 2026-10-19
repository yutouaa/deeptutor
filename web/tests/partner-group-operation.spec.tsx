import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useGroupSession } from "@/components/partners/group/useGroupSession";
import type { PartnerGroup } from "@/lib/partner-groups-api";

const fixture = vi.hoisted(() => ({ sent: [] as Record<string, unknown>[], query: vi.fn(), handlers: null as null | { onOpen: () => void; onDisconnect: () => void; onMessage: (event: { data: string }) => void }, account: "student" }));
const translate = (key: string) => key;
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: translate }) }));
vi.mock("@/hooks/useAuthStatus", () => ({ useAuthStatus: () => ({ loading: false, statusAvailable: true, enabled: true, isAdmin: false, userId: fixture.account }) }));
vi.mock("@/features/plans/MyPlanSection", () => ({ usePlanAdmission: () => ({ allowed: true }) }));
vi.mock("@/features/plans/api", () => ({ fetchPlanOperation: fixture.query }));
vi.mock("@/lib/partner-groups-api", async original => ({ ...(await original<typeof import("@/lib/partner-groups-api")>()), getPartnerGroupHistory: vi.fn(async () => []) }));
vi.mock("@/lib/reconnecting-websocket", () => ({ ReconnectingWebSocket: class {
  connected = true;
  constructor(_url: string, handlers: NonNullable<typeof fixture.handlers>) { fixture.handlers = handlers; }
  start() { fixture.handlers?.onOpen(); }
  stop() {}
  send(body: string) { fixture.sent.push(JSON.parse(body)); return true; }
} }));
const group = { group_id: "group", owner_id: "student", member_ids: ["partner"], members: [], discussion_mode: "panel_parallel" } as unknown as PartnerGroup;
const receive = (frame: object) => act(() => fixture.handlers?.onMessage({ data: JSON.stringify(frame) }));
const charged = () => fixture.sent.filter(body => typeof body.operation_id === "string");
beforeEach(() => { fixture.sent = []; fixture.account = "student"; fixture.query.mockReset(); });

it("assigns distinct IDs to explicit message, approval, retry and summary actions", async () => {
  const hook = renderHook(() => useGroupSession(group, "session"));
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  act(() => { expect(hook.result.current.send("Question", null)).toBe(true); });
  receive({ type: "done", operation_id: charged().at(-1)?.operation_id });
  act(() => { expect(hook.result.current.actOnInvocation("invocation", "approve")).toBe(true); });
  receive({ type: "done", operation_id: charged().at(-1)?.operation_id });
  act(() => { expect(hook.result.current.retryPartner("turn", "partner")).toBe(true); });
  receive({ type: "done", operation_id: charged().at(-1)?.operation_id });
  act(() => { expect(hook.result.current.summarizeRound("turn", "partner")).toBe(true); });
  expect(charged()).toHaveLength(4);
  expect(new Set(charged().map(body => body.operation_id)).size).toBe(4);
  expect(charged().map(body => body.action ?? "message")).toEqual(["message", "approve_invocation", "retry_partner", "summarize_round"]);
});

it("unknown confirmation queries the original ID, retains partial text and blocks another execution", async () => {
  const hook = renderHook(() => useGroupSession(group, "session"));
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  act(() => { hook.result.current.send("Keep this question", null); });
  const id = charged()[0].operation_id;
  const frames = [
    { type: "partner_started", partner_id: "partner", operation_id: id },
    { type: "partner_trace", partner_id: "partner", turn_id: "turn", operation_id: id, event: { type: "content", content: "Unfinished answer" } },
    { type: "error", content: "network interrupted", operation_id: id },
  ];
  for (const frame of frames) receive(frame);
  expect(hook.result.current.rounds[0].seats[0].streamed).toBe("Unfinished answer");
  fixture.query.mockResolvedValue({ operation_id: id, status: "unknown", result: null, partial_result: { kind: "partner_group", group_id: "group", session_key: "session", frames } });
  await act(async () => { await hook.result.current.confirmOperation(); });
  expect(fixture.query).toHaveBeenCalledWith(id);
  act(() => { expect(hook.result.current.send("Second request", null)).toBe(false); });
  expect(charged()).toHaveLength(1);
  expect(hook.result.current.pendingOperation?.operation_id).toBe(id);
  hook.unmount();
  const restored = renderHook(() => useGroupSession(group, "session"));
  await waitFor(() => expect(restored.result.current.pendingOperation?.operation_id).toBe(id));
  expect(charged()).toHaveLength(1);
  expect(restored.result.current.rounds[0].seats[0].streamed).toBe("Unfinished answer");
  restored.unmount(); fixture.account = "other";
  const other = renderHook(() => useGroupSession(group, "session"));
  await waitFor(() => expect(other.result.current.loading).toBe(false));
  expect(other.result.current.pendingOperation).toBeNull();
});

it("completed recovery replays saved receipt and a subsequent explicit action uses a new ID", async () => {
  const hook = renderHook(() => useGroupSession(group, "session"));
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  act(() => { hook.result.current.send("Question", null); });
  const id = charged()[0].operation_id;
  act(() => fixture.handlers?.onDisconnect());
  fixture.query.mockResolvedValue({ operation_id: id, status: "complete", result: { kind: "partner_group", group_id: "group", session_key: "session", frames: [{ type: "done", operation_id: id }], result: {} } });
  await act(async () => { await hook.result.current.confirmOperation(); });
  expect(hook.result.current.pendingOperation).toBeNull();
  act(() => { hook.result.current.send("New question", null); });
  expect(charged()[1].operation_id).not.toBe(id);
});
