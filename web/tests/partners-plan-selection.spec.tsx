import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import NewPartnerPage from "@/app/(workspace)/partners/new/page";

const fixture = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), push: vi.fn(), backupOptional: false }));
const translate = (key: string) => key;
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: translate }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: fixture.push }) }));
vi.mock("@/hooks/useAuthStatus", () => ({ useAuthStatus: () => ({ loading: false, statusAvailable: true, enabled: true, isAdmin: false, userId: "student" }) }));
vi.mock("@/lib/llm-options", async original => ({ ...(await original<typeof import("@/lib/llm-options")>()), listLLMOptions: fixture.list }));
vi.mock("@/lib/partners-api", () => ({ createPartner: fixture.create, getToolOptions: vi.fn(async () => ({ tools: [], builtin_tools: [], mcp_tools: [] })) }));
vi.mock("@/components/partners/PartnerModelPicker", () => ({ default: ({ onChange }: { onChange: (value: object | null) => void }) => <div><button onClick={() => onChange({ profile_id: "plan", model_id: "allowed" })}>Choose allowed</button><button onClick={() => onChange({ profile_id: "old", model_id: "expired" })}>Choose unavailable</button><button onClick={() => onChange(null)}>Clear primary</button></div> }));
vi.mock("@/components/partners/PartnerModelSelect", () => ({ default: ({ onChange, optional }: { onChange: (value: object | null) => void; optional?: boolean }) => { fixture.backupOptional = !!optional; return <button onClick={() => onChange(null)}>No backup</button>; } }));
vi.mock("@/components/partners/FaceEditor", () => ({ default: () => null }));
vi.mock("@/components/partners/PartnerAvatar", () => ({ default: () => null }));
vi.mock("@/components/partners/SoulPicker", () => ({ default: () => null }));
vi.mock("@/components/partners/ToolPicker", () => ({ default: () => null }));
vi.mock("@/components/partners/AssetPicker", () => ({ default: () => null }));
vi.mock("@/components/partners/PartnerWorkspacePicker", () => ({ default: () => null }));
const options = [{ profile_id: "plan", model_id: "allowed", model: "allowed", model_name: "Allowed", provider: "custom", profile_name: "Plan", is_active_default: false }];
const mind = async () => { render(<NewPartnerPage />); fireEvent.change(screen.getByPlaceholderText("e.g. Ada"), { target: { value: "Retained partner" } }); fireEvent.click(screen.getByRole("button", { name: "Continue" })); fireEvent.click(screen.getByRole("button", { name: "Continue" })); await screen.findByRole("button", { name: "Choose allowed" }); };
const review = () => { fireEvent.click(screen.getByRole("button", { name: "Choose allowed" })); fireEvent.click(screen.getByRole("button", { name: "Continue" })); fireEvent.click(screen.getByRole("button", { name: "Continue" })); };
beforeEach(() => { fixture.list.mockResolvedValue({ options, active: null }); fixture.create.mockResolvedValue({ partner_id: "created" }); });
it("student null and unavailable selections cannot create or start a partner", async () => {
  await mind();
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Choose unavailable" }));
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  expect(fixture.create).not.toHaveBeenCalled();
});
it("valid explicit primary and backup None create with the primary preserved", async () => {
  await mind(); fireEvent.click(screen.getByRole("button", { name: "No backup" })); review();
  fireEvent.click(screen.getByRole("button", { name: "Create partner" }));
  await waitFor(() => expect(fixture.create).toHaveBeenCalledTimes(1));
  expect(fixture.create.mock.calls[0][0]).toMatchObject({ llm_selection: { profile_id: "plan", model_id: "allowed" }, backup_llm_selection: null, start: true });
  expect(fixture.backupOptional).toBe(true);
});
it("a revoked model is rechecked before creation and keeps the identity draft", async () => {
  await mind(); review(); fixture.list.mockResolvedValue({ options: [], active: null });
  fireEvent.click(screen.getByRole("button", { name: "Create partner" }));
  await screen.findByText("The saved model is unavailable. Select a current plan model.");
  expect(fixture.create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Identity" }));
  expect(screen.getByPlaceholderText("e.g. Ada")).toHaveValue("Retained partner");
});
