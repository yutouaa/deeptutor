import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import CoWriterWorkspace from "@/features/co-writer/components/CoWriterWorkspace";
import { apiFetch } from "@/lib/api";

const fetcher = vi.hoisted(() => vi.fn());
const query = vi.hoisted(() => vi.fn());
vi.mock("@/features/plans/api", () => ({ fetchPlanOperation: query }));
const translate = (key: string) => key;

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/hooks/useAuthStatus", () => ({ useAuthStatus: () => ({ authenticated: true, loading: false, statusAvailable: true, enabled: true, isAdmin: false, userId: "student" }) }));
vi.mock("@/features/plans/MyPlanSection", () => ({ PlanAdmissionStatus: () => null, usePlanAdmission: () => ({ allowed: true, reload: vi.fn() }) }));
// The header's workspace chip has its own tests; it reads the workspace list.
vi.mock("@/components/sidebar/PageBar", () => ({ ScopeChip: () => null }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: translate, i18n: { language: "en" } }),
}));
vi.mock("@/lib/api", () => ({
  apiUrl: (path: string) => path,
  apiFetch: fetcher,
}));
vi.mock("@/components/common/MarkdownRenderer", () => ({ default: () => null }));
vi.mock("@/features/knowledge/api/catalog", () => ({
  listKnowledgeBases: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/co-writer-api", () => ({
  getCoWriterDocument: vi.fn().mockResolvedValue({
    id: "document-1",
    title: "Existing document",
    content: "Existing draft content",
    updated_at: 1,
  }),
  updateCoWriterDocument: vi.fn().mockResolvedValue({}),
  exportCoWriterDocx: vi.fn(),
}));
vi.mock("@/lib/notebook-api", () => ({
  listNotebooks: vi.fn().mockResolvedValue([]),
  createNotebook: vi.fn(),
}));
vi.mock("@/hooks/useLLMOptions", () => ({
  useLLMOptions: () => ({
    options: [
      {
        profile_id: "profile-1",
        model_id: "default-model",
        profile_name: "Primary profile",
        model_name: "Default model",
        model: "default-model",
        provider: "openai",
        is_active_default: true,
      },
      {
        profile_id: "profile-2",
        model_id: "writing-model",
        profile_name: "Writing profile",
        model_name: "Writing model",
        model: "writing-model",
        provider: "openrouter",
        is_active_default: false,
      },
    ],
    activeDefault: { profile_id: "profile-1", model_id: "default-model" },
    loading: false,
    error: false,
    refresh: vi.fn(),
  }),
}));

it("sends the selected model with a full-draft edit", async () => {
  fetcher.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ edited_text: "Edited draft", operation_id: "operation-1" }),
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const user = userEvent.setup();

  try {
    render(<CoWriterWorkspace docId="document-1" />);
    expect(await screen.findByDisplayValue("Existing draft content")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Full Draft" }));
    await user.click(await screen.findByRole("button", { name: "Select model" }));
    await user.click(
      screen.getByRole("button", { name: "Writing model | Writing profile" }),
    );
    await user.type(
      screen.getByPlaceholderText("Describe how you want the text edited..."),
      "Tighten this draft",
    );
    await user.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    const [endpoint, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(endpoint).toBe("/api/documents/actions/edit");
    expect(JSON.parse(String(init.body))).toEqual({
      text: "Existing draft content",
      instruction: "Tighten this draft",
      action: "rewrite",
      source: null,
      kb_name: null,
      llm_selection: { profile_id: "profile-2", model_id: "writing-model" },
      operation_id: expect.any(String),
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

it("queries unknown AI edits by the original ID and restores partial body only on explicit action", async () => {
  fetcher.mockRejectedValueOnce(new TypeError("lost response"));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const user = userEvent.setup();
  try {
    render(<CoWriterWorkspace docId="document-1" />);
    await screen.findByDisplayValue("Existing draft content");
    await user.click(screen.getByRole("button", { name: "Full Draft" }));
    await user.click(screen.getByRole("button", { name: "Select model" }));
    await user.click(screen.getByRole("button", { name: "Writing model | Writing profile" }));
    await user.type(screen.getByPlaceholderText("Describe how you want the text edited..."), "Keep partial output");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await screen.findByRole("button", { name: "Confirm original result" });
    const id = JSON.parse(String(fetcher.mock.calls[0][1].body)).operation_id;
    query.mockResolvedValue({ operation_id: id, status: "unknown", result: null, partial_result: { edited_text: "Unfinished paragraph", operation_id: id, unfinished: true } });
    await user.click(screen.getByRole("button", { name: "Confirm original result" }));
    expect(await screen.findByRole("textbox", { name: "Partial" })).toHaveValue("Unfinished paragraph");
    expect(screen.getByDisplayValue("Existing draft content")).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(id);
    await user.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(screen.queryByDisplayValue("Existing draft content")).toBeNull());
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); }
});
