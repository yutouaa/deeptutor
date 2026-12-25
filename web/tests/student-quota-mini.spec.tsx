import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { QuotaCard, QuotaMini, QuotaProvider } from "@/features/student-shell/QuotaCard";

type Snapshot = object | null;
const plans = vi.hoisted(() => ({
  first: null as object | null,
  /** What the 15 second poll does: a new snapshot arrives. */
  refresh: (_next: object | null) => undefined as void,
  readers: 0,
}));
vi.mock("@/features/plans/MyPlanSection", () => ({
  usePlanAdmission: () => {
    const [snapshot, setSnapshot] = useState<Snapshot>(plans.first);
    plans.refresh = setSnapshot;
    plans.readers += 1;
    return { allowed: true, snapshot, checking: false, failed: false, reload: async () => undefined };
  },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      key.replace(/{{(\w+)}}/g, (_, name: string) => String(values?.[name])),
    i18n: { language: "en" },
  }),
}));
afterEach(() => {
  cleanup();
  plans.first = null;
  plans.readers = 0;
});

const pool = (issued: number, left: number) => ({
  issued_units: String(issued),
  consumed_units: String(issued - left),
  reserved_units: "0",
  expired_units: "0",
  available_units: String(left),
  pending_units: "0",
});

const plan = (total: number, week: number, status = "active") => ({
  status,
  plan: { name: "Standard" },
  expires_at: "2027-01-01T00:00:00Z",
  base: pool(1000, total),
  addons: [],
  week: { limit_units: "250", remaining_units: String(week), reserved_units: "0", pending_units: "0" },
  totals: { held_units: "0", pending_units: "0", admission_available_units: String(Math.min(total, week)) },
});

const mini = () => screen.getByTestId("quota-mini");

it("shows whichever of the two allowances runs out first", () => {
  plans.first = plan(900, 100);
  const onOpen = vi.fn();
  render(<QuotaProvider><QuotaMini onOpen={onOpen} /></QuotaProvider>);
  expect(mini()).toHaveTextContent("40%");
  expect(mini()).toHaveAccessibleName("This week 40% left");
  fireEvent.click(mini());
  expect(onOpen).toHaveBeenCalledTimes(1);

  act(() => plans.refresh(plan(150, 150)));
  expect(mini()).toHaveAccessibleName("Total quota 15% left");
});

it("does not put a number on a plan that has ended", () => {
  plans.first = plan(900, 100, "expired");
  render(<QuotaProvider><QuotaMini onOpen={vi.fn()} /></QuotaProvider>);
  expect(mini()).not.toHaveTextContent("%");
  expect(mini()).toHaveTextContent("Quota");
});

it("keeps its place while the plan is still being read", () => {
  const { container } = render(<QuotaProvider><QuotaMini onOpen={vi.fn()} /></QuotaProvider>);
  expect(screen.queryByTestId("quota-mini")).toBeNull();
  expect(container.firstElementChild).toHaveClass("h-11");
});

it("reads the plan once for both shapes, and a refresh redraws nothing else in the sidebar", () => {
  plans.first = plan(900, 100);
  const drawHistory = vi.fn(() => null);
  const History = drawHistory;
  render(
    <QuotaProvider>
      <QuotaMini onOpen={vi.fn()} />
      <History />
      <QuotaCard />
    </QuotaProvider>,
  );
  expect(plans.readers).toBe(1);
  expect(drawHistory).toHaveBeenCalledTimes(1);

  act(() => plans.refresh(plan(900, 50)));
  expect(mini()).toHaveTextContent("20%");
  expect(screen.getByText("20% left")).toBeInTheDocument();
  expect(drawHistory).toHaveBeenCalledTimes(1);
});
