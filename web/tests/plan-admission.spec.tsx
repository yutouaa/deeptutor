import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PlanAdmissionStatus, usePlanAdmission } from "@/features/plans/MyPlanSection";
import { GrantEditor } from "@/features/multi-user/components/GrantEditor";
import { SettingsProvider, useSettings } from "@/features/settings/store/SettingsStore";
import ModelSelector from "@/components/chat/home/ModelSelector";
const snapshot = {
  account_id: "student", updated_at: "2026-10-13T00:00:00Z", status: "active" as const,
  period_id: "original-period", entitlement_revision: 7,
  plan: { template_id: "base", version: 1, revision: 1, kind: "plan" as const, name: "Starter", enabled: true, level: 1, total_units: "100000000", weekly_units: "30000000", grant_units: null, duration_days: 30, models: [{ profile_id: "profile", model_id: "tutor", meter_id: "trusted", rates_units: { input: "1000000", output: "2000000" } }], price: null, currency: "CNY" as const },
  started_at: "2026-10-01T00:00:00Z", expires_at: "2026-10-31T00:00:00Z", next_reset_at: null,
  base: { issued_units: "100000000", consumed_units: "20000000", reserved_units: "10000000", expired_units: "0", available_units: "70000000", pending_units: "10000000" },
  week: { index: 1, started_at: "2026-10-08T00:00:00Z", expires_at: "2026-10-15T00:00:00Z", limit_units: "30000000", consumed_units: "20000000", reserved_units: "10000000", remaining_units: "0", pending_units: "10000000" },
  addons: [{ grant_id: "grant-1", template_id: "addon", version: 1, name: "Standard add-on", granted_at: "2026-10-12T00:00:00Z", expires_at: "2026-10-31T00:00:00Z", issued_units: "5000000", consumed_units: "0", reserved_units: "0", expired_units: "0", available_units: "5000000", pending_units: "0" }],
  totals: { addon_available_units: "5000000", held_units: "10000000", pending_units: "10000000", normal_available_units: "0", admission_available_units: "5000000" },
};
const mocks = vi.hoisted(() => ({ me: vi.fn(), fetch: vi.fn(), admin: vi.fn(), resources: vi.fn(), grant: vi.fn(), saveGrant: vi.fn(), auth: { enabled: true, authenticated: true, isAdmin: false, loading: false, statusAvailable: true, userId: "student" } }));
const translate = (key: string, values?: Record<string, unknown>) => key.replace(/{{(\w+)}}/g, (_match, name) => String(values?.[name] ?? name));
vi.mock("@/features/multi-user/api", () => ({ fetchAdminResources: mocks.resources, fetchUserGrant: mocks.grant, saveUserGrant: mocks.saveGrant }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: translate, i18n: { language: "en" } }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/auth", () => ({ fetchAuthStatus: vi.fn(async () => ({ enabled: true, authenticated: true, role: "user", is_admin: false, user_id: "student" })) }));
vi.mock("@/lib/api", () => ({ apiUrl: (path: string) => path, apiFetch: mocks.fetch }));
vi.mock("@/context/AppShellContext", () => ({ useAppShell: () => ({ codeBlockTheme: "github", codeBlockShowLineNumbers: true, codeBlockWrapLongLines: true }) }));
vi.mock("@/hooks/useAuthStatus", () => ({ useAuthStatus: () => mocks.auth }));
vi.mock("@/features/plans/api", async original => ({ ...(await original<typeof import("@/features/plans/api")>()), fetchMyPlan: mocks.me, fetchAdminPlans: mocks.admin }));
beforeEach(() => { Object.assign(mocks.auth, { enabled: true, isAdmin: false, loading: false, statusAvailable: true }); mocks.me.mockResolvedValue(snapshot); });
it("admission stays blocked while unknown and accepts only the server joint balance", async () => {
  const hook = renderHook(() => usePlanAdmission());
  expect(hook.result.current.allowed).toBe(false);
  await waitFor(() => expect(hook.result.current.allowed).toBe(true));
  expect(hook.result.current.snapshot?.week?.remaining_units).toBe("0");
  expect(hook.result.current.snapshot?.totals.admission_available_units).toBe("5000000");
});
it("expiry or a failed refresh blocks a retained positive balance", async () => {
  const hook = renderHook(() => usePlanAdmission());
  await waitFor(() => expect(hook.result.current.allowed).toBe(true));
  mocks.me.mockRejectedValueOnce(new Error("offline"));
  await act(async () => { await hook.result.current.reload(); });
  expect(hook.result.current.allowed).toBe(false);
  expect(hook.result.current.snapshot?.totals.admission_available_units).toBe("5000000");
  mocks.me.mockResolvedValueOnce({ ...snapshot, status: "expired" });
  await act(async () => { await hook.result.current.reload(); });
  expect(hook.result.current.allowed).toBe(false);
});
it("admin configuration does not require a student plan and missing auth remains blocked", async () => {
  mocks.auth.isAdmin = true;
  const admin = renderHook(() => usePlanAdmission());
  expect(admin.result.current.allowed).toBe(true);
  expect(mocks.me).not.toHaveBeenCalled();
  admin.unmount();
  mocks.auth.isAdmin = false; mocks.auth.statusAvailable = false;
  const unknown = renderHook(() => usePlanAdmission());
  expect(unknown.result.current.allowed).toBe(false);
  expect(unknown.result.current.checking).toBe(false);
  expect(mocks.me).not.toHaveBeenCalled();
});

it("resolved auth failure offers a refresh entry without requesting the plan or admitting work", async () => {
  mocks.auth.statusAvailable = false;
  render(<PlanAdmissionStatus operationId="original" />);
  await screen.findByRole("button", { name: "Refresh" });
  expect(screen.queryByText("Confirming plan points…")).toBeNull();
  expect(mocks.me).not.toHaveBeenCalled();
});

it("grant model checks and count derive from the active frozen plan, while non-model saves preserve history", async () => {
  const historical = [{ profile_id: "old", model_ids: ["old-a", "old-b"] }];
  const grant = { version: 2, user_id: "student", models: { llm: historical }, knowledge_bases: [], skills: [], partners: [], enabled_tools: null, mcp_tools: null, exec_enabled: null, learning_policy: null };
  mocks.admin.mockResolvedValue({ accounts: [{ account_id: "student", snapshot }] });
  mocks.grant.mockResolvedValue(grant);
  mocks.saveGrant.mockImplementation(async (_id, value) => value);
  mocks.resources.mockResolvedValue({ models: { llm: [{ profile_id: "profile", name: "Profile", models: [{ model_id: "tutor", name: "Tutor" }] }] }, knowledge_bases: [{ resource_id: "kb", name: "Textbook", source: "admin" }], skills: [], partners: [], tools: [], mcp_tools: [], reading_materials: [], reading_extensions: [] });
  render(<GrantEditor userId="student" />);
  expect(await screen.findByText("1 models")).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "Tutor · Profile" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Tutor · Profile" })).toBeDisabled();
  expect(screen.getByText("Historical model grants (inactive)")).toBeInTheDocument();
  expect(screen.getByText("old: old-a · old-b")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "Textbook" }));
  fireEvent.click(screen.getByRole("button", { name: "Save assignments" }));
  await waitFor(() => expect(mocks.saveGrant).toHaveBeenCalled());
  expect(mocks.saveGrant.mock.calls[0][1].models.llm).toEqual(historical);
});
it("student settings preload and saved personal draft never request the platform catalog, draft or status", async () => {
  mocks.fetch.mockImplementation(async (url: string) => {
    if (url !== "/api/settings/ui") throw new Error(`unexpected platform preload ${url}`);
    return new Response(JSON.stringify({ theme: "snow", language: "en", response_language: "zh", code_block_theme: "dracula", code_block_show_line_numbers: true, code_block_wrap_long_lines: true }));
  });
  const hook = renderHook(() => useSettings(), { wrapper: SettingsProvider });
  await waitFor(() => expect(hook.result.current.settingsLoading).toBe(false));
  await act(async () => { await hook.result.current.saveDraft(); });
  expect(mocks.fetch.mock.calls.map(([url]) => url)).toEqual(["/api/settings/ui"]);
  expect(sessionStorage.getItem("dt:settings:personal-draft:student")).not.toBeNull();
});

it("closing the model menu with Escape restores trigger focus without changing the saved model", () => {
  const onChange = vi.fn();
  render(<ModelSelector options={[{ profile_id: "profile", model_id: "tutor", profile_name: "Profile", model_name: "Tutor", model: "tutor", provider: "openai", is_active_default: true }]} activeDefault={{ profile_id: "profile", model_id: "tutor" }} value={null} loading={false} error={false} onChange={onChange} />);
  const trigger = screen.getByRole("button", { name: "Select model" });
  fireEvent.click(trigger);
  const model = screen.getByRole("button", { name: "Tutor | Profile" });
  model.focus();
  fireEvent.keyDown(model, { key: "Escape" });
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("button", { name: "Tutor | Profile" })).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

