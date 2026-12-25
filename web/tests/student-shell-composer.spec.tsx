import { useRef } from "react";
import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BrainCircuit, MessageSquare, PenLine } from "lucide-react";

import ChatComposer from "@/components/chat/home/ChatComposer";
import type { CapabilityDef } from "@/features/capabilities/presentation";
import type { LLMOption } from "@/lib/llm-options";
import { rememberShellProfile, resetShellProfileForTests } from "@/lib/shell-profile";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) =>
      options ? key.replace(/\{\{(\w+)\}\}/g, (_match, name) => options[name] ?? "") : key,
    i18n: { language: "en" },
  }),
}));

vi.mock("@/lib/workspace-drafts", () => ({
  currentWorkspaceDraftLocation: () => ({ workspaceId: "", pathname: "/chat" }),
  readWorkspaceDraft: vi.fn().mockResolvedValue(null),
  saveWorkspaceDraft: vi.fn().mockResolvedValue(undefined),
}));

const admission = vi.hoisted(() => ({
  current: {
    allowed: true,
    snapshot: null as unknown,
    checking: false,
    failed: false,
    reload: vi.fn(),
  },
}));

vi.mock("@/features/plans/MyPlanSection", () => ({
  usePlanAdmission: () => admission.current,
  PlanAdmissionStatus: () => <div>default plan status</div>,
}));

const chat: CapabilityDef = {
  value: "",
  label: "Chat",
  description: "Flexible conversation",
  icon: MessageSquare,
  allowedTools: [],
};
const solve: CapabilityDef = { ...chat, value: "deep_solve", label: "Deep Solve", icon: BrainCircuit };
const practice: CapabilityDef = { ...chat, value: "deep_question", label: "Quiz", icon: PenLine };

const planModel = (supports_vision: boolean): LLMOption => ({
  profile_id: "plan",
  model_id: "tutor",
  profile_name: "Plan",
  model_name: "Tutor",
  model: "tutor",
  provider: "relay",
  supports_vision,
  is_active_default: true,
});

function expiredSnapshot() {
  const empty = "0";
  return {
    account_id: "student",
    updated_at: "2026-12-04T00:00:00Z",
    status: "expired",
    period_id: null,
    entitlement_revision: 1,
    plan: null,
    started_at: null,
    expires_at: null,
    next_reset_at: null,
    base: {
      issued_units: "100",
      consumed_units: "100",
      reserved_units: empty,
      expired_units: empty,
      available_units: empty,
      pending_units: empty,
    },
    week: null,
    addons: [],
    totals: {
      addon_available_units: empty,
      held_units: empty,
      pending_units: empty,
      normal_available_units: empty,
      admission_available_units: empty,
    },
  };
}

function Harness({
  llm = [planModel(true)],
  onSelectCapability = () => {},
  onSend = () => {},
  onCancelStreaming = () => {},
  isStreaming = false,
  inputDisabled = false,
  preparingImages = 0,
}: {
  llm?: LLMOption[];
  onSelectCapability?: (value: string) => void;
  onSend?: (content: string) => void;
  onCancelStreaming?: () => void;
  isStreaming?: boolean;
  inputDisabled?: boolean;
  preparingImages?: number;
}) {
  const composerRef = useRef<HTMLDivElement>(null);
  const capMenuRef = useRef<HTMLDivElement>(null);
  const capBtnRef = useRef<HTMLButtonElement>(null);
  const spaceMenuRef = useRef<HTMLDivElement>(null);
  const spaceBtnRef = useRef<HTMLButtonElement>(null);
  const dragCounter = useRef(0);
  const selection = llm[0] ? { profile_id: llm[0].profile_id, model_id: llm[0].model_id } : null;
  return (
    <ChatComposer
      composerRef={composerRef}
      capMenuRef={capMenuRef}
      capBtnRef={capBtnRef}
      spaceMenuRef={spaceMenuRef}
      spaceBtnRef={spaceBtnRef}
      dragCounter={dragCounter}
      dragging={false}
      capMenuOpen={false}
      spaceMenuOpen={false}
      hasMessages={false}
      attachments={[]}
      attachmentError={null}
      activeCap={chat}
      knowledgeBases={[]}
      llmOptions={llm}
      activeLLMDefault={selection}
      llmSelection={selection}
      llmOptionsLoading={false}
      llmOptionsError={false}
      selectedNotebookRecords={[]}
      selectedBookReferences={[]}
      selectedHistorySessions={[]}
      selectedAgentSessions={[]}
      selectedQuestionEntries={[]}
      notebookReferenceGroups={[]}
      selectedPersona={null}
      selectedMemoryFiles={[]}
      selectedKnowledgeBases={[]}
      isStreaming={isStreaming}
      inputDisabled={inputDisabled}
      preparingImages={preparingImages}
      queueWhileStreaming
      isVisualizeMode={false}
      capabilityNeedsConfig={false}
      capabilityConfigConfirmed={false}
      onRequestConfigConfirm={() => {}}
      capabilities={[chat, solve, practice]}
      onSetCapMenuOpen={() => {}}
      onSetSpaceMenuOpen={() => {}}
      onToggleKB={() => {}}
      onSelectLLM={() => {}}
      onSelectNotebookPicker={() => {}}
      onSelectBookPicker={() => {}}
      onSelectHistoryPicker={() => {}}
      onSelectAgentsPicker={() => {}}
      onSelectQuestionBankPicker={() => {}}
      onSelectPersonaPicker={() => {}}
      onSelectMemoryPicker={() => {}}
      onClearPersona={() => {}}
      onToggleMemoryFile={() => {}}
      onSend={onSend}
      onRemoveAttachment={() => {}}
      onRemoveHistory={() => {}}
      onRemoveAgent={() => {}}
      onRemoveBookReference={() => {}}
      onRemoveNotebook={() => {}}
      onRemoveQuestion={() => {}}
      onDragEnter={() => {}}
      onDragLeave={() => {}}
      onDragOver={() => {}}
      onDrop={() => {}}
      onPaste={() => {}}
      onAddFiles={() => {}}
      onSelectCapability={onSelectCapability}
      onCancelStreaming={onCancelStreaming}
    />
  );
}

beforeEach(() => {
  window.localStorage.clear();
  resetShellProfileForTests();
  admission.current = { allowed: true, snapshot: null, checking: false, failed: false, reload: vi.fn() };
});

afterEach(() => {
  cleanup();
  resetShellProfileForTests();
  vi.restoreAllMocks();
});

function signInAsStudent() {
  rememberShellProfile({ authenticated: true, role: "user", preset: "student" });
}

it("keeps the full composer for everyone who is not a student", async () => {
  render(<Harness />);
  // 资料菜单按需加载，等它出现。
  expect(await screen.findByRole("button", { name: "Resources" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Record voice" })).toBeInTheDocument();
  expect(screen.getByText("default plan status")).toBeInTheDocument();
  expect(screen.queryByRole("radiogroup", { name: "Study modes" })).toBeNull();
});

it("gives a student the message box, three study modes and nothing else", () => {
  signInAsStudent();
  const onSelectCapability = vi.fn();
  render(<Harness onSelectCapability={onSelectCapability} />);

  const modes = screen.getByRole("radiogroup", { name: "Study modes" });
  expect(modes).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: /Q&A/ })).toHaveAttribute("aria-checked", "true");
  fireEvent.click(screen.getByRole("radio", { name: /Solve a problem/ }));
  expect(onSelectCapability).toHaveBeenCalledWith("deep_solve");
  fireEvent.click(screen.getByRole("radio", { name: /Practice questions/ }));
  expect(onSelectCapability).toHaveBeenCalledWith("deep_question");

  // No materials menu, voice, model picker, plan figures or classic mode chip.
  expect(screen.queryByRole("button", { name: "Resources" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Record voice" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Select model" })).toBeNull();
  expect(screen.queryByText("default plan status")).toBeNull();
  expect(screen.queryByText("Current plan models")).toBeNull();
});

it("offers the camera and gallery only when the plan's model reads photos", () => {
  signInAsStudent();
  const { rerender } = render(<Harness llm={[planModel(true)]} />);
  expect(screen.getByRole("button", { name: "Add an image" })).toBeInTheDocument();

  rerender(<Harness llm={[planModel(false)]} />);
  expect(screen.queryByRole("button", { name: "Add an image" })).toBeNull();
});

it("says in words why a student cannot send, and points to the administrator", () => {
  signInAsStudent();
  admission.current = { ...admission.current, allowed: false, snapshot: expiredSnapshot() };
  render(<Harness />);
  expect(screen.getByRole("status")).toHaveTextContent(/administrator/i);
});

it("stays quiet while the student has quota left", () => {
  signInAsStudent();
  render(<Harness />);
  expect(screen.queryByRole("status")).toBeNull();
});

it("does not open the @ list for a student", () => {
  signInAsStudent();
  render(<Harness />);
  const box = screen.getByRole("textbox");
  fireEvent.change(box, { target: { value: "@", selectionStart: 1 } });
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(screen.queryByText("Chat History")).toBeNull();
});

it("holds sending until a picked photo is ready, but not typing", async () => {
  signInAsStudent();
  const onSend = vi.fn();
  const { rerender } = render(<Harness onSend={onSend} preparingImages={1} />);
  expect(screen.getByText("Preparing the photo…")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Add an image" })).toBeDisabled();

  const box = screen.getByRole("textbox");
  fireEvent.change(box, { target: { value: "第 3 题怎么做" } });
  expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  fireEvent.keyDown(box, { key: "Enter" });
  expect(onSend).not.toHaveBeenCalled();
  expect(box).toHaveValue("第 3 题怎么做");

  rerender(<Harness onSend={onSend} />);
  expect(screen.queryByText("Preparing the photo…")).toBeNull();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
  });
  expect(onSend).toHaveBeenCalledTimes(1);
});

it("turns the arrow straight into Stop while a sent question is handed over", () => {
  signInAsStudent();
  const { rerender } = render(<Harness />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "什么是导数" } });

  // Handed over, not yet accepted: the words are still in the box.
  rerender(<Harness isStreaming inputDisabled />);
  expect(screen.queryByRole("button", { name: "Queue message" })).toBeNull();
  expect(screen.getAllByRole("button", { name: "Stop generating" })).toHaveLength(1);

  // Words typed during an answer are a next message, and Stop gets its own button.
  rerender(<Harness isStreaming />);
  expect(screen.getByRole("button", { name: "Queue message" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Stop generating" })).toBeEnabled();
});

it("does not take the second tap of a double tap on Send for a stop", async () => {
  signInAsStudent();
  const onSend = vi.fn();
  const onCancelStreaming = vi.fn();
  const props = { onSend, onCancelStreaming };
  const { rerender } = render(<Harness {...props} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "什么是导数" } });
  const tap = (name: string, at: number) => {
    const event = createEvent.click(screen.getByRole("button", { name }));
    Object.defineProperty(event, "timeStamp", { value: at });
    return act(async () => {
      fireEvent(screen.getByRole("button", { name }), event);
    });
  };
  await tap("Send", 1000);
  expect(onSend).toHaveBeenCalledTimes(1);
  rerender(<Harness {...props} isStreaming />);
  await tap("Stop generating", 1200);
  expect(onCancelStreaming).not.toHaveBeenCalled();
  await tap("Stop generating", 1700);
  expect(onCancelStreaming).toHaveBeenCalledTimes(1);
});

it("shows that Stop was heard, and gives it back if nothing stopped", () => {
  vi.useFakeTimers();
  try {
    signInAsStudent();
    const onCancelStreaming = vi.fn();
    render(<Harness isStreaming onCancelStreaming={onCancelStreaming} />);
    const stop = () => screen.getByRole("button", { name: "Stop generating" });
    fireEvent.click(stop());
    expect(onCancelStreaming).toHaveBeenCalledTimes(1);
    expect(stop()).toBeDisabled();
    act(() => vi.advanceTimersByTime(6000));
    expect(stop()).toBeEnabled();
  } finally {
    vi.useRealTimers();
  }
});
