import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { PlanSnapshot } from "@/features/plans/types";
import { QuotaMini } from "@/features/student-shell/QuotaCard";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      key.replace(/{{(\w+)}}/g, (_, name: string) => String(values?.[name])),
    i18n: { language: "en" },
  }),
}));
afterEach(cleanup);

const pool = (issued: number, left: number) => ({
  issued_units: String(issued),
  consumed_units: String(issued - left),
  reserved_units: "0",
  expired_units: "0",
  available_units: String(left),
  pending_units: "0",
});

const plan = (total: number, week: number, status: PlanSnapshot["status"] = "active") =>
  ({
    snapshot: {
      status,
      plan: { name: "Standard" },
      expires_at: "2027-01-01T00:00:00Z",
      base: pool(1000, total),
      addons: [],
      week: { limit_units: "250", remaining_units: String(week), reserved_units: "0", pending_units: "0" },
      totals: { held_units: "0", pending_units: "0", admission_available_units: String(Math.min(total, week)) },
    },
  }) as unknown as Parameters<typeof QuotaMini>[0]["plan"];

it("shows whichever of the two allowances runs out first", () => {
  const onOpen = vi.fn();
  const { rerender } = render(<QuotaMini plan={plan(900, 100)} onOpen={onOpen} />);
  const mini = screen.getByTestId("quota-mini");
  expect(mini).toHaveTextContent("40%");
  expect(mini).toHaveAccessibleName("This week 40% left");
  fireEvent.click(mini);
  expect(onOpen).toHaveBeenCalledTimes(1);

  rerender(<QuotaMini plan={plan(150, 150)} onOpen={onOpen} />);
  expect(mini).toHaveAccessibleName("Total quota 15% left");
});

it("does not put a number on a plan that has ended", () => {
  render(<QuotaMini plan={plan(900, 100, "expired")} onOpen={vi.fn()} />);
  expect(screen.getByTestId("quota-mini")).not.toHaveTextContent("%");
  expect(screen.getByTestId("quota-mini")).toHaveTextContent("Quota");
});

it("keeps its place while the plan is still being read", () => {
  const { container } = render(
    <QuotaMini plan={{ snapshot: null } as Parameters<typeof QuotaMini>[0]["plan"]} onOpen={vi.fn()} />,
  );
  expect(screen.queryByTestId("quota-mini")).toBeNull();
  expect(container.firstElementChild).toHaveClass("h-11");
});
