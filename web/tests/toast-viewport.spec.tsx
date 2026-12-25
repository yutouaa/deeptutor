import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import ToastViewport from "@/components/common/ToastViewport";
import { notify } from "@/lib/notifications";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const toast = (message: string) => screen.getByText(message).closest(".animate-pop-in")!;

it("fades a toast out before removing it, by the timer or by hand", () => {
  render(<ToastViewport />);
  act(() => {
    notify("Saved", { durationMs: 1000 });
    notify("Could not save", { tone: "error", durationMs: 5000 });
  });

  act(() => vi.advanceTimersByTime(1000));
  expect(toast("Saved")).toHaveClass("opacity-0");
  expect(toast("Could not save")).not.toHaveClass("opacity-0");
  act(() => vi.advanceTimersByTime(120));
  expect(screen.queryByText("Saved")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(toast("Could not save")).toHaveClass("opacity-0");
  act(() => vi.advanceTimersByTime(120));
  expect(screen.queryByText("Could not save")).toBeNull();
  // Its own timer still fires later and finds nothing to do.
  act(() => vi.advanceTimersByTime(5000));
  expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
});
