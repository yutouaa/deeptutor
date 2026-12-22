import React, { useEffect, useState } from "react";
import userEvent from "@testing-library/user-event";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import {
  SettingsProvider,
  defaultCatalog,
  useSettings,
} from "@/features/settings/store/SettingsStore";
import { useStagedSettings } from "@/features/settings/store/useStagedSettings";
import { SettingsToolbar } from "@/components/settings/SettingsToolbar";
import DocumentParsing from "@/features/settings/sections/DocumentParsingSettingsSection";
import { MinerUEngineSettings } from "@/components/settings/MinerUEngineSettings";
import Capabilities from "@/features/settings/sections/CapabilitiesSettingsSection";
import Appearance from "@/features/settings/sections/AppearanceSettingsSection";
import { UiSettingsProvider } from "@/features/settings/store/UiSettingsProvider";
import { stageRegistryAction } from "@/lib/provider-registry";
import { updateRecoveryPrincipal } from "@/lib/recovery-principal";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  theme: vi.fn(),
  push: vi.fn(),
  auth: vi.fn(),
}));
vi.mock("@/lib/api", () => ({
  apiUrl: (s: string) => s,
  apiFetch: (...args: unknown[]) => mocks.fetch(...args),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));
const t = (key: string, values?: Record<string, unknown>) => key.replace(/{{(.*?)}}/g, (_, name) => String(values?.[name] ?? name));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t, i18n: { language: "en" } }),
}));
vi.mock("@/lib/theme", async () => {
  const actual = await vi.importActual<typeof import("@/lib/theme")>("@/lib/theme");
  return {
    ...actual,
    setTheme: (...args: unknown[]) => mocks.theme(...args),
  };
});
vi.mock("@/context/AppShellContext", () => ({
  useAppShell: () => ({
    codeBlockTheme: "github",
    codeBlockShowLineNumbers: false,
    codeBlockWrapLongLines: false,
  }),
}));
vi.mock("@/lib/llm-options", () => ({
  invalidateLLMOptionsCache: vi.fn(),
  listLLMOptions: vi.fn(async () => ({ active: null, options: [] })),
}));
let settings: ReturnType<typeof useSettings>;
let live: ReturnType<typeof defaultCatalog>;
let stored: any;
let resources: Record<string, any>;
const reply = (value: unknown, ok = true) => ({
  ok,
  status: ok ? 200 : 422,
  json: async () => value,
});
beforeEach(() => {
  updateRecoveryPrincipal(null);
  mocks.auth.mockReset();
  mocks.auth.mockResolvedValue({ enabled: true, authenticated: true, is_admin: true, role: "admin", user_id: "fixture-admin" });
  live = defaultCatalog();
  stored = null;
  mocks.push.mockReset();
  resources = {
    workspace: { path: "/original" },
    capabilities: {
      chat: { temperature: 0.2, max_rounds: 12, stage_budgets: { exploring: 4096, responding: 8000 } },
      solve: { temperature: 0.3, max_tokens: 8192, max_rounds: 12, max_replans: 2 },
      research: { temperature: 0.5, max_tokens: 12000, researching: { note_agent_mode: "auto", tool_timeout: 60, tool_max_retries: 2, paper_search_years_limit: 3 } },
      question: { temperature: 0.7, max_tokens: 4096, exploring: { max_iterations: 8, tool_summarizer: { enabled: true, max_tokens: 800 } } },
      co_writer: { temperature: 0.7, max_tokens: 4096 },
      vision_solver: { temperature: 0.2, max_tokens: 4096 },
      math_animator: { temperature: 0.4, max_tokens: 12000 },
      visualize: { temperature: 0.15, max_tokens: 32768 },
    },
    "video-learning": { provider: "youtube" },
  };
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (url === "/api/settings")
      return reply({
        catalog: live,
        ui: { theme: "snow", language: "en", response_language: "en" },
      });
    if (url === "/api/settings/draft") {
      if (method === "PUT") stored = JSON.parse(String(init?.body));
      if (method === "DELETE") stored = null;
      return reply({ draft: stored });
    }
    if (url === "/api/settings/apply") {
      live = stored.catalog;
      stored = null;
      return reply({ catalog: live });
    }
    const key = url === "/api/capabilities/settings" ? "capabilities" : url.split("/").pop()!;
    if (method === "PUT") resources[key] = JSON.parse(String(init?.body));
    return reply(resources[key] ?? {});
  });
});
function Capture() {
  const value = useSettings();
  useEffect(() => {
    settings = value;
  }, [value]);
  return null;
}
function Editor({ name }: { name: string }) {
  const [liveValue, setLiveValue] = useState(resources[name]);
  const [draft, edit] = useStagedSettings(name, liveValue, setLiveValue);
  const isSubagent = name.startsWith("subagent:");
  return (
    <input
      aria-label={name}
      value={isSubagent ? draft.model ?? "" : draft.path ?? draft.provider}
      onChange={(e) =>
        edit(
          isSubagent
            ? { model: e.target.value }
            : name === "workspace"
            ? { path: e.target.value }
            : { provider: e.target.value },
        )
      }
    />
  );
}
function App({ page = "workspace" }: { page?: string }) {
  return (
    <SettingsProvider>
      <UiSettingsProvider>
        <Capture />
        <SettingsToolbar />
        {page === "capabilities" ? (
          <Capabilities />
        ) : page === "appearance" ? (
          <Appearance />
        ) : page === "document-parsing" ? (
          <DocumentParsing />
        ) : page === "mineru" ? (
          <MinerUEngineSettings />
        ) : page ? (
          <Editor key={page} name={page} />
        ) : null}
      </UiSettingsProvider>
    </SettingsProvider>
  );
}
async function ready() {
  await waitFor(() => expect(settings.settingsLoading).toBe(false));
}
const writes = (endpoint: string) =>
  mocks.fetch.mock.calls.filter(
    ([url, init]) => url === endpoint && init?.method === "PUT",
  );

it("keeps edits across pages, saves a real draft, and applies every page from one toolbar", async () => {
  const view = render(<App />);
  await ready();
  fireEvent.change(screen.getByLabelText("workspace"), {
    target: { value: "/draft" },
  });
  expect(writes("/api/settings/workspace")).toHaveLength(0);
  view.rerender(<App page="video-learning" />);
  fireEvent.change(screen.getByLabelText("video-learning"), {
    target: { value: "invidious" },
  });
  fireEvent.click(screen.getByText("Save draft"));
  await waitFor(() => expect(settings.draftState).toBe("saved"));
  expect(stored.extensions.workspace.path).toBe("/draft");
  expect(resources.workspace.path).toBe("/original");
  view.rerender(<App />);
  expect(screen.getByLabelText("workspace")).toHaveValue("/draft");
  fireEvent.click(screen.getByText("Apply changes"));
  await waitFor(() => expect(settings.draftState).toBe("clean"));
  expect(resources.workspace.path).toBe("/draft");
  expect(resources["video-learning"].provider).toBe("invidious");
  expect(stored).toBeNull();
});

it("restores a stored draft on remount, and Discard restores the live value without a write", async () => {
  const view = render(<App />);
  await ready();
  fireEvent.change(screen.getByLabelText("workspace"), {
    target: { value: "/draft" },
  });
  await act(() => settings.saveDraft());
  view.unmount();
  render(<App />);
  await ready();
  await waitFor(() =>
    expect(screen.getByLabelText("workspace")).toHaveValue("/draft"),
  );
  await act(() => settings.discardDraft());
  expect(screen.getByLabelText("workspace")).toHaveValue("/original");
  expect(writes("/api/settings/workspace")).toHaveLength(0);
});

it("keeps failed changes pending and allows retry", async () => {
  render(<App />);
  await ready();
  fireEvent.change(screen.getByLabelText("workspace"), {
    target: { value: "/invalid" },
  });
  const implementation = mocks.fetch.getMockImplementation()!;
  mocks.fetch.mockImplementation((url, init) =>
    url === "/api/settings/workspace"
      ? reply({ detail: "Invalid folder" }, false)
      : implementation(url, init),
  );
  await act(() => settings.applyCatalog());
  expect(settings.draftState).toBe("unsaved");
  expect(screen.getByLabelText("workspace")).toHaveValue("/invalid");
  expect(settings.toast).toContain("Could not apply");
  mocks.fetch.mockImplementation(implementation);
  await act(() => settings.applyCatalog());
  expect(settings.draftState).toBe("clean");
});

it.each(["/api/settings/draft", "/api/settings/apply"])("shows a denied %s write without losing the editable draft", async endpoint => {
  live.services.llm.profiles.push({ id: "saved", name: "Saved profile", binding: "custom", base_url: "", api_key: "", api_version: "", models: [] });
  render(<App page="" />);
  await ready();
  await act(async () => settings.mutateCatalog(next => {
    next.services.llm.profiles[0].name = "Retained draft";
  }));
  const original = mocks.fetch.getMockImplementation()!;
  mocks.fetch.mockImplementation((url, init) => url === endpoint && init?.method !== "GET"
    ? { ...reply({ detail: "Check the service account write permissions; your draft was retained." }, false), status: 503 }
    : original(url, init));
  await act(() => settings.applyCatalog());
  expect(settings.toast).toContain("service account write permissions");
  expect(settings.draft.services.llm.profiles[0].name).toBe("Retained draft");
  expect(live.services.llm.profiles[0].name).not.toBe("Retained draft");
  mocks.fetch.mockImplementation(original);
  await act(() => settings.applyCatalog());
  expect(settings.draftState).toBe("clean");
  expect(live.services.llm.profiles[0].name).toBe("Retained draft");
});

it("stages language and appearance without changing browser preferences until Apply", async () => {
  render(<App page="appearance" />);
  await ready();
  await act(async () => {
    await settings.updateTheme("dark");
    await settings.updateLanguage("zh");
    await settings.updateCodeBlockShowLineNumbers(true);
  });
  expect(settings.theme).toBe("dark");
  expect(settings.language).toBe("zh");
  expect(settings.codeBlockShowLineNumbers).toBe(true);
  expect(mocks.theme).not.toHaveBeenCalled();
  expect(writes("/api/settings/ui")).toHaveLength(0);
  await act(() => settings.discardDraft());
  expect(settings.theme).toBe("snow");
  await act(() => settings.updateTheme("dark"));
  await act(() => settings.applyCatalog());
  expect(mocks.theme).toHaveBeenCalledWith("dark");
  expect(resources.ui.theme).toBe("dark");
});

it("syncs response_language when aligned with language and preserves explicit divergence", async () => {
  render(<App page="appearance" />);
  await ready();
  await act(async () => {
    await settings.updateLanguage("ja");
  });
  expect(settings.language).toBe("ja");
  expect(settings.responseLanguage).toBe("ja");

  await act(() => settings.discardDraft());
  expect(settings.language).toBe("en");
  expect(settings.responseLanguage).toBe("en");

  await act(async () => {
    await settings.updateResponseLanguage("fr");
    await settings.updateLanguage("de");
  });
  expect(settings.language).toBe("de");
  expect(settings.responseLanguage).toBe("fr");

  await act(() => settings.applyCatalog());
  expect(resources.ui.language).toBe("de");
  expect(resources.ui.response_language).toBe("fr");
});

it("removes pending state when an edit is reverted", async () => {
  render(<App />);
  await ready();
  fireEvent.change(screen.getByLabelText("workspace"), {
    target: { value: "/draft" },
  });
  fireEvent.change(screen.getByLabelText("workspace"), {
    target: { value: "/original" },
  });
  expect(settings.draftState).toBe("clean");
});

it("stages default and task model choices against newly added draft models", async () => {
  render(<App page="" />);
  await ready();
  await act(async () =>
    settings.mutateCatalog((next) => {
      next.services.llm.profiles.push({
        id: "p",
        name: "new",
        binding: "custom",
        base_url: "",
        api_key: "",
        api_version: "",
        models: [{ id: "m", name: "m", model: "m" }],
      });
      stageRegistryAction(next, {
        kind: "default",
        service: "llm",
        profile_id: "p",
        model_id: "m",
      });
      stageRegistryAction(next, {
        kind: "task_choice",
        task: {
          mode: "reference",
          selection: { profile_id: "p", model_id: "m" },
        },
      });
    }),
  );
  expect(settings.draft.services.task.mode).toBe("reference");
  expect(live.services.llm.profiles).toHaveLength(0);
  await act(() => settings.applyCatalog());
  expect(live.services.llm.active_model_id).toBe("m");
  expect(live.services.task.selection?.model_id).toBe("m");
});

it("applies a restored draft while its editor is mounted without reverting the display", async () => {
  stored = {
    catalog: live,
    extensions: { workspace: { path: "/restored" } },
  };
  render(<App />);
  await ready();
  await waitFor(() =>
    expect(screen.getByLabelText("workspace")).toHaveValue("/restored"),
  );
  await act(() => settings.applyCatalog());
  expect(settings.draftState).toBe("clean");
  expect(screen.getByLabelText("workspace")).toHaveValue("/restored");
});

it("persists a restored subagent draft before clearing it", async () => {
  const subagent = { enabled: true, model: "restored-model", effort: "high" };
  resources["subagent:opencode"] = {};
  stored = {
    catalog: live,
    extensions: { "subagent:opencode": subagent },
  };
  render(<App page="subagent:opencode" />);
  await ready();

  await waitFor(() =>
    expect(screen.getByLabelText("subagent:opencode")).toHaveValue(
      "restored-model",
    ),
  );
  await act(() => settings.applyCatalog());

  const subagentWriteIndex = mocks.fetch.mock.calls.findIndex(
    ([url, init]) =>
      url === "/api/subagents/settings" && init?.method === "PUT",
  );
  const catalogApplyIndex = mocks.fetch.mock.calls.findIndex(
    ([url, init]) => url === "/api/settings/apply" && init?.method === "POST",
  );
  expect(JSON.parse(String(mocks.fetch.mock.calls[subagentWriteIndex][1]?.body)))
    .toEqual({ backends: { opencode: subagent } });
  expect(subagentWriteIndex).toBeLessThan(catalogApplyIndex);
  expect(settings.draftState).toBe("clean");
  expect(stored).toBeNull();
});

it("keeps the toolbar available when reverting an already saved draft", async () => {
  render(<App />);
  await ready();
  fireEvent.change(screen.getByLabelText("workspace"), {
    target: { value: "/draft" },
  });
  await act(() => settings.saveDraft());
  fireEvent.change(screen.getByLabelText("workspace"), {
    target: { value: "/original" },
  });
  expect(settings.draftState).toBe("unsaved");
  await act(() => settings.discardDraft());
  expect(stored).toBeNull();
  expect(settings.draftState).toBe("clean");
});

it("stages parser URL edits immediately and keeps them when changing parser panels", async () => {
  resources["document-parsing"] = {
    engine: "docling",
    engines: {
      docling: { mode: "remote", api_base_url: "http://parser-old" },
      tika: { server_url: "http://tika-old" },
      mineru: { mode: "local" },
    },
    available_engines: [
      { id: "docling", name: "Docling", available: true },
      { id: "tika", name: "Tika", available: true },
    ],
    readiness: {},
    installable: [],
    mineru: { api_token_set: false },
  };
  const view = render(<App page="document-parsing" />);
  await ready();
  fireEvent.change(await screen.findByDisplayValue("http://parser-old"), {
    target: { value: "http://parser-draft" },
  });
  expect(settings.draftState).toBe("unsaved");
  expect(writes("/api/settings/document-parsing")).toHaveLength(0);
  expect(
    screen.queryByRole("button", { name: "Save remote server" }),
  ).toBeNull();
  view.rerender(<App page="" />);
  await act(() => settings.applyCatalog());
  expect(resources["document-parsing"].engines.docling.api_base_url).toBe(
    "http://parser-draft",
  );
  expect(resources["document-parsing"].engines).not.toHaveProperty("mineru");
});

it("stages MinerU credentials and restores them when revisiting the page", async () => {
  resources.mineru = {
    settings: { mode: "cloud", api_base_url: "http://mineru" },
    api_token_set: false,
  };
  const view = render(<App page="mineru" />);
  await ready();
  fireEvent.change(await screen.findByPlaceholderText("Paste API token"), {
    target: { value: "test-only-token" },
  });
  expect(settings.draftState).toBe("unsaved");
  expect(writes("/api/settings/mineru")).toHaveLength(0);
  view.rerender(<App page="" />);
  view.rerender(<App page="mineru" />);
  expect(await screen.findByPlaceholderText("Paste API token")).toHaveValue(
    "test-only-token",
  );
  await act(() => settings.discardDraft());
  expect(screen.getByPlaceholderText("Paste API token")).toHaveValue("");
});

it("applies MinerU credentials and clears dirty state cleanly", async () => {
  resources.mineru = {
    settings: { mode: "cloud", api_base_url: "http://mineru" },
    api_token_set: false,
  };
  render(<App page="mineru" />);
  await ready();
  fireEvent.change(await screen.findByPlaceholderText("Paste API token"), {
    target: { value: "applied-token" },
  });
  expect(settings.draftState).toBe("unsaved");
  await act(() => settings.applyCatalog());
  expect(writes("/api/settings/mineru")).toHaveLength(1);
  expect(resources.mineru.api_token).toBe("applied-token");
  expect(settings.draftState).toBe("clean");
  expect(settings.hasUnsavedChanges).toBe(false);
});

it("applies MinerU credentials from within document-parsing page without leaving unsaved state", async () => {
  resources["document-parsing"] = {
    engine: "mineru",
    engines: {
      mineru: { mode: "local", api_base_url: "https://mineru.net" },
    },
    available_engines: [
      { id: "mineru", name: "MinerU", available: true },
    ],
    readiness: { mineru: { ready: true } },
    installable: [],
    mineru: { api_token_set: false },
  };
  resources.mineru = {
    settings: { mode: "local", api_base_url: "https://mineru.net" },
    api_token_set: false,
  };
  render(<App page="document-parsing" />);
  await ready();
  fireEvent.click(await screen.findByRole("button", { name: "Cloud API" }));
  fireEvent.change(await screen.findByPlaceholderText("Paste API token"), {
    target: { value: "cloud-token-123" },
  });
  expect(settings.draftState).toBe("unsaved");
  await act(() => settings.applyCatalog());
  expect(writes("/api/settings/mineru")).toHaveLength(1);
  expect(settings.draftState).toBe("clean");
  expect(settings.hasUnsavedChanges).toBe(false);
});

it("allows incomplete model drafts but blocks Apply before writing any live settings", async () => {
  render(<App />);
  await ready();
  fireEvent.change(screen.getByLabelText("workspace"), {
    target: { value: "/draft" },
  });
  await act(async () =>
    settings.mutateCatalog((next) => {
      next.services.llm.profiles.push({
        id: "new",
        name: "new",
        binding: "custom",
        api_key: "",
        api_version: "",
        base_url: "",
        models: [{ id: "new", name: "new", model: "" }],
      });
    }),
  );
  await act(() => settings.saveDraft());
  expect(stored.catalog.services.llm.profiles[0].models[0].model).toBe("");
  await act(() => settings.applyCatalog());
  expect(settings.draftState).toBe("saved");
  // Apply names the model and opens the editor that can fix it, instead of
  // failing with a message that points at no visible field.
  expect(mocks.push).toHaveBeenCalledWith(
    "/settings/llm?profile=new&model=new",
  );
  expect(settings.toast).toContain(
    "Add a model ID for new on the Language models page before applying changes.",
  );
  expect(
    mocks.fetch.mock.calls.filter(([url]) => url === "/api/settings/apply"),
  ).toHaveLength(0);
  expect(writes("/api/settings/workspace")).toHaveLength(0);
  expect(live.services.llm.profiles).toHaveLength(0);
});

it("preserves the distinction between untouched and explicitly cleared MinerU tokens", async () => {
  resources.mineru = {
    settings: { mode: "cloud", api_base_url: "http://mineru" },
    api_token_set: true,
  };
  render(<App page="mineru" />);
  await ready();
  const token = await screen.findByPlaceholderText("••••••••••••");
  fireEvent.click(screen.getByRole("button", { name: "Show API token" }));
  expect(token).toHaveAttribute("type", "text");
  expect(settings.hasUnsavedChanges).toBe(false);
  fireEvent.change(token, { target: { value: "replacement" } });
  fireEvent.change(token, { target: { value: "" } });
  expect(settings.hasUnsavedChanges).toBe(true);
  await act(() => settings.applyCatalog());
  expect(JSON.parse(String(writes("/api/settings/mineru")[0][1].body))).toHaveProperty("api_token", "");
});

it("keeps edits made while Apply is pending for the next Apply", async () => {
  render(<App />);
  await ready();
  fireEvent.change(screen.getByLabelText("workspace"), { target: { value: "/first" } });
  const implementation = mocks.fetch.getMockImplementation()!;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  mocks.fetch.mockImplementation(async (url, init) => {
    if (url === "/api/settings/workspace" && init?.method === "PUT") await gate;
    return implementation(url, init);
  });
  let applying!: Promise<void>;
  act(() => { applying = settings.applyCatalog(); });
  await waitFor(() => expect(writes("/api/settings/workspace")).toHaveLength(1));
  fireEvent.change(screen.getByLabelText("workspace"), { target: { value: "/second" } });
  await act(async () => { release(); await applying; });
  expect(resources.workspace.path).toBe("/first");
  expect(screen.getByLabelText("workspace")).toHaveValue("/second");
  expect(settings.draftState).toBe("unsaved");
  await act(() => settings.applyCatalog());
  expect(resources.workspace.path).toBe("/second");
  expect(settings.draftState).toBe("clean");
});

vi.mock("@/lib/auth", () => ({ fetchAuthStatus: (...args: unknown[]) => mocks.auth(...args) }));

const studentAuth = (user_id: string) => ({
  enabled: true, authenticated: true, is_admin: false, role: "user", user_id,
});
const switchAccount = (user_id: string) => updateRecoveryPrincipal(studentAuth(user_id));

it.each(["auth", "ui", "ui-json"])("ignores the old account's delayed %s response and keeps student settings usable", async (stage) => {
  switchAccount("alice");
  let release!: (value: unknown) => void;
  const old = new Promise((resolve) => { release = resolve; });
  const fallback = mocks.fetch.getMockImplementation()!;
  let intercepted = false;
  if (stage === "auth") {
    mocks.auth.mockImplementationOnce(() => { intercepted = true; return old; });
  } else {
    mocks.auth.mockResolvedValue(studentAuth("alice"));
  }
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (stage !== "auth" && !intercepted && url === "/api/settings/ui" && !init?.method) {
      intercepted = true;
      return stage === "ui" ? old : { ...reply({}), json: () => old };
    }
    return fallback(url, init);
  });
  render(<App page="" />);
  await waitFor(() => expect(intercepted).toBe(true));
  resources.ui = { theme: "dark", language: "zh", response_language: "zh", content_font_scale: 125 };
  mocks.auth.mockResolvedValue(studentAuth("bob"));
  await act(async () => switchAccount("bob"));
  await waitFor(() => expect(settings.language).toBe("zh"));
  await act(async () => release(stage === "auth"
    ? { enabled: true, authenticated: true, is_admin: true, role: "admin", user_id: "alice" }
    : stage === "ui" ? reply({ theme: "snow", language: "en" }) : { theme: "snow", language: "en" }));
  expect(settings.theme).toBe("dark");
  expect(settings.contentFontScale).toBe(125);
  expect(settings.catalogEditable).toBe(false);
  expect(mocks.fetch.mock.calls.some(([url]) => url === "/api/settings" || url === "/api/settings/draft")).toBe(false);
  await act(async () => { await settings.updateLanguage("en"); await settings.saveDraft(); });
  expect(sessionStorage.getItem("dt:settings:personal-draft:bob")).toContain('"language":"en"');
  await act(() => settings.applyCatalog());
  expect(resources.ui.language).toBe("en");
  await act(() => settings.discardDraft());
  const before = mocks.fetch.mock.calls.length;
  await act(async () => {
    expect(await settings.applyService("llm")).toBe(false);
    expect(await settings.saveProvider("llm", "private")).toBe(false);
    expect(await settings.saveRegistry({ kind: "default", service: "llm", profile_id: "private" })).toBe(false);
    expect(await settings.stagePreset("private-preset")).toBe(false);
  });
  expect(mocks.fetch.mock.calls).toHaveLength(before);
  expect(mocks.fetch.mock.calls.some(([url]) => url === "/api/settings/draft")).toBe(false);
});

it.each(["service", "registry", "provider"])("ignores a stale administrator %s save after switching to a student", async (operation) => {
  switchAccount("alice");
  live.services.llm.profiles = [{
    id: "private", name: "Private admin", binding: "openai", api_key: "private-sentinel", base_url: "https://private.invalid/v1", api_version: "",
    models: [{ id: "m", name: "M", model: "private-model" }],
  }];
  render(<App page="" />);
  await ready();
  let release!: (value: unknown) => void;
  const old = new Promise((resolve) => { release = resolve; });
  const fallback = mocks.fetch.getMockImplementation()!;
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) =>
    url === `/api/settings/apply/${operation}` ? old : fallback(url, init));
  let saving!: Promise<boolean>;
  await act(async () => {
    saving = operation === "service" ? settings.applyService("llm")
      : operation === "provider" ? settings.saveProvider("llm", "private")
      : settings.saveRegistry({ kind: "default", service: "llm", profile_id: "private", model_id: "m" });
  });
  await waitFor(() => expect(settings.applying).toBe(true));
  mocks.auth.mockResolvedValue(studentAuth("bob"));
  resources.ui = { theme: "snow", language: "zh", response_language: "zh" };
  await act(async () => switchAccount("bob"));
  await waitFor(() => expect(settings.language).toBe("zh"));
  await act(async () => { release(reply({ catalog: live, draft: { catalog: live } })); expect(await saving).toBe(false); });
  expect(settings.catalogEditable).toBe(false);
  expect(settings.catalog.services.llm.profiles).toEqual([]);
  expect(settings.draft.services.llm.profiles).toEqual([]);
  expect(settings.applying).toBe(false);
  expect(JSON.stringify(settings.draft)).not.toContain("private-sentinel");
});
function parserResource(engine: string, available = false) {
  return {
    engine,
    engines: { docling: { mode: "local" } },
    available_engines: [
      { id: "text_only", name: "Text-only", available: true },
      ...["docling", "markitdown", "liteparse", "pymupdf4llm"].map((id) => ({
        id, name: id, available: id === engine && available,
      })),
    ],
    readiness: {},
    installable: ["docling", "markitdown", "liteparse", "pymupdf4llm"],
    mineru: { api_token_set: false },
  };
}

it.each(["docling", "markitdown", "liteparse", "pymupdf4llm"])(
  "shows deployment instructions and rechecks %s without installing packages",
  async (engine) => {
    resources["document-parsing"] = parserResource(engine);
    render(<App page="document-parsing" />);
    await ready();
    const recheck = await screen.findByRole("button", { name: "Recheck availability" });
    expect(screen.getByText(`parse-${engine}`)).toBeInTheDocument();
    expect(screen.getByText(`python scripts/install_extras.py parse-${engine}`)).toBeInTheDocument();
    expect(screen.getByText(`deeptutor module install parser-${engine}`)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download & install" })).not.toBeInTheDocument();
    resources["document-parsing"] = parserResource(engine, true);
    fireEvent.click(recheck);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Recheck availability" })).not.toBeInTheDocument());
    expect(mocks.fetch.mock.calls.filter(([url]) => String(url).includes("document-parsing/install"))).toHaveLength(0);
    expect(writes("/api/settings/document-parsing")).toHaveLength(0);
  },
);

it("refreshes availability without replacing the pending parser selection", async () => {
  resources["document-parsing"] = parserResource("text_only");
  render(<App page="document-parsing" />);
  await ready();
  fireEvent.click(await screen.findByRole("button", { name: /^markitdown\s*Not installed/ }));
  const recheck = await screen.findByRole("button", { name: "Recheck availability" });
  const refreshed = parserResource("markitdown", true);
  resources["document-parsing"] = { ...refreshed, engine: "text_only" };
  fireEvent.click(recheck);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Recheck availability" })).not.toBeInTheDocument());
  expect(settings.pendingExtensionPayload("document-parsing")).toHaveProperty("engine", "markitdown");
  expect(screen.getByRole("button", { name: /^markitdown\s*Active/ })).toBeInTheDocument();
  expect(writes("/api/settings/document-parsing")).toHaveLength(0);
});

it("reports a failed recheck, retains guidance, and allows retry when still missing", async () => {
  resources["document-parsing"] = parserResource("markitdown");
  render(<App page="document-parsing" />);
  await ready();
  const recheck = await screen.findByRole("button", { name: "Recheck availability" });
  const fetch = mocks.fetch.getMockImplementation()!;
  let resolve: (value: unknown) => void = () => {};
  mocks.fetch.mockImplementation((url: string, init?: RequestInit) =>
    url === "/api/settings/document-parsing"
      ? new Promise((done) => { resolve = done; })
      : fetch(url, init),
  );
  fireEvent.click(recheck);
  expect(screen.getByRole("button", { name: "Checking availability…" })).toBeDisabled();
  await act(async () => resolve(reply({ detail: "Parser server unavailable" }, false)));
  expect(await screen.findByRole("alert")).toHaveTextContent("Parser server unavailable");
  expect(screen.getByText("python scripts/install_extras.py parse-markitdown")).toBeInTheDocument();
  mocks.fetch.mockImplementation(fetch);
  fireEvent.click(screen.getByRole("button", { name: "Recheck availability" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(screen.getByRole("status")).toHaveTextContent("This parser is still unavailable");
  expect(mocks.fetch.mock.calls.filter(([url]) => String(url).includes("document-parsing/install"))).toHaveLength(0);
});


it("focuses the repair timeout from a book without changing settings", async () => {
  const previous = window.location.href;
  window.history.replaceState(null, "", "/settings/capabilities?focus=repair-timeout");
  try {
    render(<App page="capabilities" />);
    const input = await screen.findByRole("spinbutton", { name: "Code repair timeout per attempt (seconds)" });
    await waitFor(() => expect(input).toHaveFocus());
    expect(settings.draftState).toBe("clean");
    expect(writes("/api/capabilities/settings")).toHaveLength(0);
  } finally {
    window.history.replaceState(null, "", previous);
  }
});

it("shows the repair timeout default without persisting it when other settings are applied", async () => {
  render(<App page="capabilities" />);
  const timeout = await screen.findByRole("spinbutton", { name: "Code repair timeout per attempt (seconds)" });
  expect(timeout).toHaveValue(180);
  expect(timeout).toHaveAccessibleDescription("Each code repair is timed separately, even while the model is responding. Default: 180 seconds; range: 1–3600. Applies to subsequent render attempts.");
  fireEvent.blur(timeout);
  expect(settings.draftState).toBe("clean");
  fireEvent.change(screen.getByRole("spinbutton", { name: "Exploring (max tokens)" }), { target: { value: "6000" } });
  await waitFor(() => expect(settings.draftState).toBe("unsaved"));
  await act(() => settings.applyCatalog());
  expect(settings.draftState).toBe("clean");
  expect(resources.capabilities.chat.stage_budgets.exploring).toBe(6000);
  expect(resources.capabilities.math_animator).not.toHaveProperty("repair_timeout");
  expect(timeout).toHaveValue(180);
});

it("keeps a configured repair timeout in the draft across remounts and applies it on request", async () => {
  resources.capabilities.math_animator.repair_timeout = 420;
  const view = render(<App page="capabilities" />);
  const timeout = await screen.findByRole("spinbutton", { name: "Code repair timeout per attempt (seconds)" });
  expect(timeout).toHaveValue(420);
  fireEvent.change(timeout, { target: { value: "600" } });
  await waitFor(() => expect(settings.draftState).toBe("unsaved"));
  expect(writes("/api/capabilities/settings")).toHaveLength(0);
  await act(() => settings.saveDraft());
  expect(stored.extensions.capabilities.math_animator.repair_timeout).toBe(600);
  expect(resources.capabilities.math_animator.repair_timeout).toBe(420);
  view.unmount();
  const restored = render(<App page="capabilities" />);
  await ready();
  // The provider restores the draft independently of the page loading its controls.
  await waitFor(() => {
    expect(settings.draftState).toBe("saved");
    expect(screen.getByRole("spinbutton", { name: "Code repair timeout per attempt (seconds)" })).toHaveValue(600);
  });
  fireEvent.click(screen.getByText("Apply changes"));
  await waitFor(() => expect(settings.draftState).toBe("clean"));
  expect(writes("/api/capabilities/settings")).toHaveLength(1);
  expect(stored).toBeNull();
  expect(resources.capabilities.math_animator.repair_timeout).toBe(600);
  restored.unmount();
  render(<App page="capabilities" />);
  expect(await screen.findByRole("spinbutton", { name: "Code repair timeout per attempt (seconds)" })).toHaveValue(600);
});

it("allows clearing and typing the repair timeout without clamping intermediate edits", async () => {
  const user = userEvent.setup();
  render(<App page="capabilities" />);
  const timeout = await screen.findByRole("spinbutton", { name: "Code repair timeout per attempt (seconds)" });
  await user.click(timeout);
  await user.keyboard("{End}{Backspace}{Backspace}{Backspace}");
  expect(timeout).toHaveValue(null);
  await user.type(timeout, "600");
  expect(timeout).toHaveValue(600);
  await user.tab();
  await act(() => settings.applyCatalog());
  expect(resources.capabilities.math_animator.repair_timeout).toBe(600);
});

it.each(["", "0", "3601", "1.5"])("rejects invalid repair timeout %j before any draft or runtime write", async (value) => {
  render(<App page="capabilities" />);
  const timeout = await screen.findByRole("spinbutton", { name: "Code repair timeout per attempt (seconds)" });
  fireEvent.change(timeout, { target: { value } });
  fireEvent.blur(timeout);
  expect(timeout).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a whole number between 1 and 3600 seconds for code repair.");
  expect(timeout).toHaveValue(value === "" ? null : Number(value));
  await waitFor(() => expect(settings.draftState).toBe("unsaved"));
  await act(() => settings.saveDraft());
  expect(writes("/api/settings/draft")).toHaveLength(0);
  await act(() => settings.applyCatalog());
  expect(writes("/api/settings/draft")).toHaveLength(0);
  expect(writes("/api/capabilities/settings")).toHaveLength(0);
  expect(resources.capabilities.math_animator).not.toHaveProperty("repair_timeout");
});

it("preserves invalid input across pages and prevents applying it from another page", async () => {
  const view = render(<App page="capabilities" />);
  const timeout = await screen.findByRole("spinbutton", { name: "Code repair timeout per attempt (seconds)" });
  fireEvent.change(timeout, { target: { value: "3601" } });
  await waitFor(() => expect(settings.draftState).toBe("unsaved"));
  view.rerender(<App />);
  await screen.findByLabelText("workspace");
  await act(() => settings.saveDraft());
  await act(() => settings.applyCatalog());
  expect(writes("/api/settings/draft")).toHaveLength(0);
  expect(writes("/api/capabilities/settings")).toHaveLength(0);
  view.rerender(<App page="capabilities" />);
  expect(await screen.findByRole("spinbutton", { name: "Code repair timeout per attempt (seconds)" })).toHaveValue(3601);
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a whole number between 1 and 3600 seconds for code repair.");
  await act(() => settings.discardDraft());
  await waitFor(() => expect(screen.getByRole("spinbutton", { name: "Code repair timeout per attempt (seconds)" })).toHaveValue(180));
});

it.each(["1", "3600", "1e3"])("normalizes valid raw timeout %s when applying from another page", async (value) => {
  const view = render(<App page="capabilities" />);
  const timeout = await screen.findByRole("spinbutton", { name: "Code repair timeout per attempt (seconds)" });
  fireEvent.change(timeout, { target: { value } });
  await waitFor(() => expect(settings.draftState).toBe("unsaved"));
  view.rerender(<App />);
  await screen.findByLabelText("workspace");
  await act(() => settings.applyCatalog());
  expect(resources.capabilities.math_animator.repair_timeout).toBe(Number(value));
  expect(typeof resources.capabilities.math_animator.repair_timeout).toBe("number");
});

it("discards an unsaved repair timeout without writing it", async () => {
  render(<App page="capabilities" />);
  const timeout = await screen.findByRole("spinbutton", { name: "Code repair timeout per attempt (seconds)" });
  fireEvent.change(timeout, { target: { value: "300" } });
  await waitFor(() => expect(settings.draftState).toBe("unsaved"));
  await act(() => settings.discardDraft());
  await waitFor(() => expect(timeout).toHaveValue(180));
  expect(settings.draftState).toBe("clean");
  expect(writes("/api/capabilities/settings")).toHaveLength(0);
  expect(resources.capabilities.math_animator).not.toHaveProperty("repair_timeout");
});
