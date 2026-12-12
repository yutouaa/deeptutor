import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AdminPlansTabs from "@/features/plans/AdminPlansTabs";

// 套餐页的页签：后台首页的提醒带着 ?tab=pending / ?tab=meters 过来，要直接落在对应的页签上；
// 没带或写错了，就还是「套餐与加包」。面板本身有各自的测试，这里换成占位。

const mocks = vi.hoisted(() => ({ search: new URLSearchParams() }));

vi.mock("next/navigation", () => ({ useSearchParams: () => mocks.search }));

vi.mock("@/features/plans/PlansWorkspace", () => ({ default: () => <p>plans panel</p> }));
vi.mock("@/features/plans/AdminOps", () => ({
  PendingPanel: () => <p>pending panel</p>,
  MetersPanel: () => <p>meters panel</p>,
  UsagePanel: () => <p>usage panel</p>,
}));

const { t } = vi.hoisted(() => ({ t: (key: string) => key }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t }) }));

async function mount(query = "") {
  mocks.search = new URLSearchParams(query);
  await act(async () => {
    render(<AdminPlansTabs />);
  });
}

const selectedTab = () => screen.getAllByRole("tab").find((tab) => tab.getAttribute("aria-selected") === "true");

beforeEach(() => {
  mocks.search = new URLSearchParams();
});

afterEach(() => cleanup());

describe("the plan administration tabs", () => {
  it("opens on the plans tab by default and mounts only that panel", async () => {
    await mount();

    expect(selectedTab()?.textContent).toBe("Plans and add-ons");
    expect(screen.getByText("plans panel")).toBeTruthy();
    expect(screen.queryByText("pending panel")).toBeNull();
  });

  it.each([
    ["pending", "Pending reconciliation", "pending panel"],
    ["meters", "Disabled meters", "meters panel"],
    ["usage", "Usage and cost", "usage panel"],
  ])("opens straight on the %s tab when the address asks for it", async (id, label, panel) => {
    await mount(`tab=${id}`);

    expect(selectedTab()?.textContent).toBe(label);
    expect(screen.getByText(panel)).toBeTruthy();
    // The plans panel does not load behind the tab the admin came for.
    expect(screen.queryByText("plans panel")).toBeNull();
  });

  it("falls back to the plans tab for a tab it does not know", async () => {
    await mount("tab=nonsense");

    expect(selectedTab()?.textContent).toBe("Plans and add-ons");
  });

  it("keeps a panel mounted after leaving it, so an unsaved draft survives", async () => {
    await mount();

    fireEvent.click(screen.getByRole("tab", { name: "Disabled meters" }));

    expect(selectedTab()?.textContent).toBe("Disabled meters");
    expect(screen.getByText("meters panel")).toBeTruthy();
    expect(screen.getByText("plans panel")).toBeTruthy();
    expect(screen.getByText("plans panel").closest("[role=tabpanel]")?.hasAttribute("hidden")).toBe(true);
  });
});
