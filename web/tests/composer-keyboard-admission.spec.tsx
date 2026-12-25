import { createRef, type ComponentProps } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MessageSquare } from "lucide-react";

import ChatComposer from "@/components/chat/home/ChatComposer";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/lib/workspace-drafts", () => ({
  currentWorkspaceDraftLocation: () => ({ workspaceId: "", pathname: "/chat" }),
  readWorkspaceDraft: async () => null,
  saveWorkspaceDraft: async () => undefined,
}));
// 本 fork：发送还要通过套餐准入；本用例只验证键盘与配置确认，准入固定为放行。
vi.mock("@/features/plans/MyPlanSection", () => ({
  usePlanAdmission: () => ({
    allowed: true, snapshot: null, checking: false, failed: false, reload: async () => undefined,
  }),
  PlanAdmissionStatus: () => null,
}));

function composer(overrides: Partial<ComponentProps<typeof ChatComposer>> = {}) {
  const onSend = vi.fn();
  const onRequestConfigConfirm = vi.fn();
  const noop = () => undefined;
  const props: ComponentProps<typeof ChatComposer> = {
    composerRef: createRef(), capMenuRef: createRef(), capBtnRef: createRef(),
    spaceMenuRef: createRef(), spaceBtnRef: createRef(), dragCounter: { current: 0 },
    dragging: false, capMenuOpen: false, spaceMenuOpen: false, hasMessages: true,
    attachments: [], attachmentError: null,
    activeCap: { value: "", label: "Chat", description: "Chat", icon: MessageSquare,
      allowedTools: [] },
    // 本 fork：发送前必须选中当前套餐内的模型，否则准入会先于配置确认拦下。
    knowledgeBases: [],
    llmOptions: [{ profile_id: "fixture", model_id: "allowed", model: "allowed",
      model_name: "Allowed model", profile_name: "Fixture", provider: "custom",
      is_active_default: true }],
    activeLLMDefault: null, llmSelection: { profile_id: "fixture", model_id: "allowed" },
    llmOptionsLoading: false, llmOptionsError: false,
    selectedNotebookRecords: [], selectedBookReferences: [], selectedHistorySessions: [],
    selectedAgentSessions: [], selectedQuestionEntries: [], notebookReferenceGroups: [],
    selectedPersona: null, selectedMemoryFiles: [], selectedKnowledgeBases: [],
    isStreaming: false, isVisualizeMode: false, capabilityNeedsConfig: false,
    capabilityConfigConfirmed: false, onRequestConfigConfirm, capabilities: [],
    onSetCapMenuOpen: noop, onSetSpaceMenuOpen: noop, onToggleKB: noop,
    onSelectLLM: noop, onSelectNotebookPicker: noop, onSelectBookPicker: noop,
    onSelectHistoryPicker: noop, onSelectAgentsPicker: noop, onSelectQuestionBankPicker: noop,
    onSelectPersonaPicker: noop, onSelectMemoryPicker: noop, onClearPersona: noop,
    onToggleMemoryFile: noop, onSend, onRemoveAttachment: noop, onRemoveHistory: noop,
    onRemoveAgent: noop, onRemoveBookReference: noop, onRemoveNotebook: noop,
    onRemoveQuestion: noop, onDragEnter: noop, onDragLeave: noop, onDragOver: noop,
    onDrop: noop, onPaste: noop, onAddFiles: noop, onSelectCapability: noop,
    onCancelStreaming: noop,
    ...overrides,
  };
  render(<ChatComposer {...props} />);
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "Explain limits" } });
  return { input, onSend, onRequestConfigConfirm };
}

it("opens the required configuration on Enter and preserves the unsent draft", async () => {
  const { input, onSend, onRequestConfigConfirm } = composer({ capabilityNeedsConfig: true });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(onRequestConfigConfirm).toHaveBeenCalledOnce());
  expect(onSend).not.toHaveBeenCalled();
  expect(input).toHaveValue("Explain limits");
});

it("sends an answer with Enter while the streaming turn awaits the user", async () => {
  const { input, onSend } = composer({ isStreaming: true, awaitingUserReply: true });
  await act(async () => { fireEvent.keyDown(input, { key: "Enter" }); });
  expect(onSend).toHaveBeenCalledExactlyOnceWith("Explain limits");
  expect(input).toHaveValue("");
});

it("does not admit a message while the session is loading", () => {
  const { input, onSend } = composer({ inputDisabled: true });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onSend).not.toHaveBeenCalled();
  expect(input).toHaveValue("Explain limits");
});

it("preserves text while an ordinary turn is streaming", () => {
  const { input, onSend } = composer({ isStreaming: true });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onSend).not.toHaveBeenCalled();
  expect(input).toHaveValue("Explain limits");
});

it("preserves the queued draft when the selected model is no longer allowed", async () => {
  const { input, onSend } = composer({ isStreaming: true, queueWhileStreaming: true,
    llmSelection: { profile_id: "removed", model_id: "untrusted" } });
  await act(async () => { fireEvent.keyDown(input, { key: "Enter" }); });
  expect(onSend).not.toHaveBeenCalled();
  expect(input).toHaveValue("Explain limits");
});

it("sends confirmed configuration and keeps Shift Enter available", async () => {
  const { input, onSend } = composer({ capabilityNeedsConfig: true, capabilityConfigConfirmed: true });
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(onSend).not.toHaveBeenCalled();
  await act(async () => { fireEvent.keyDown(input, { key: "Enter" }); });
  expect(onSend).toHaveBeenCalledExactlyOnceWith("Explain limits");
});

it("queues a message with Enter while a turn streams on a surface that queues", async () => {
  const { input, onSend } = composer({ isStreaming: true, queueWhileStreaming: true });
  await act(async () => { fireEvent.keyDown(input, { key: "Enter" }); });
  expect(onSend).toHaveBeenCalledExactlyOnceWith("Explain limits");
  expect(input).toHaveValue("");
});

it("queues a message with the Queue message button while a turn streams", async () => {
  const { input, onSend } = composer({ isStreaming: true, queueWhileStreaming: true });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Queue message" })); });
  expect(onSend).toHaveBeenCalledExactlyOnceWith("Explain limits");
  expect(input).toHaveValue("");
});

it("preserves the draft when a second send is refused during preflight", () => {
  const reject = vi.fn(() => false);
  const { input } = composer({ onSend: reject });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(reject).toHaveBeenCalledOnce();
  expect(input).toHaveValue("Explain limits");
});

it("keeps the draft when asynchronous admission is refused", async () => {
  const onSend = vi.fn(async () => false);
  const { input } = composer({ onSend });
  await act(async () => { fireEvent.keyDown(input, { key: "Enter" }); });
  expect(onSend).toHaveBeenCalledOnce();
  expect(input).toHaveValue("Explain limits");
});

it("does not clear text typed during a delayed admission", async () => {
  let accept!: (value: boolean) => void;
  const pending = new Promise<boolean>((resolve) => { accept = resolve; });
  const { input } = composer({ onSend: () => pending });
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.change(input, { target: { value: "Second draft" } });
  await act(async () => { accept(true); });
  expect(input).toHaveValue("Second draft");
});

/** 820x1106 的平板：点进输入框以后可视区矮了 `lost` 像素，然后发送。 */
async function sendOnTablet(lost: number, { closesWhileSending = false } = {}) {
  const viewport = Object.assign(new EventTarget(), { width: 820, height: 1106, scale: 1 });
  vi.stubGlobal("visualViewport", viewport);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(pointer: coarse)",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const resize = (height: number) => {
    viewport.height = height;
    viewport.dispatchEvent(new Event("resize"));
  };
  const onSend = vi.fn(async () => {
    if (closesWhileSending) resize(1106);
  });
  const { input } = composer({ onSend });
  input.focus();
  resize(1106 - lost);
  await act(async () => { fireEvent.keyDown(input, { key: "Enter" }); });
  expect(onSend).toHaveBeenCalledOnce();
  // 发送后把光标放回来是下一帧的事。
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
  return input;
}
afterEach(() => vi.unstubAllGlobals());

it("puts the keyboard away after sending on a tablet, so the answer has the whole screen", async () => {
  expect(await sendOnTablet(380)).not.toHaveFocus();
});

it("does not bring the keyboard back when it closed while the question was being accepted", async () => {
  // 点「发送」的那一下焦点就离开了输入框，等服务端答应时键盘往往已经收好了。
  expect(await sendOnTablet(380, { closesWhileSending: true })).not.toHaveFocus();
});

it("keeps the caret when the tablet has a real keyboard", async () => {
  expect(await sendOnTablet(60)).toHaveFocus();
});
