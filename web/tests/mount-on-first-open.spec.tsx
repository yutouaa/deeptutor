import React from "react";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MountOnFirstOpen } from "@/components/common/MountOnFirstOpen";

function Probe({ onMount }: { onMount: () => void }) {
  React.useEffect(() => {
    onMount();
  }, [onMount]);
  return <div data-testid="probe">弹层内容</div>;
}

describe("MountOnFirstOpen", () => {
  it("第一次打开之前不挂载子组件", async () => {
    const onMount = vi.fn();
    await act(async () => {
      render(
        <MountOnFirstOpen open={false}>
          <Probe onMount={onMount} />
        </MountOnFirstOpen>,
      );
    });
    expect(screen.queryByTestId("probe")).toBeNull();
    expect(onMount).not.toHaveBeenCalled();
  });

  it("打开时挂载，关闭后继续留在树里（退场动画不受影响）", async () => {
    const onMount = vi.fn();
    const ui = (open: boolean) => (
      <MountOnFirstOpen open={open}>
        <Probe onMount={onMount} />
      </MountOnFirstOpen>
    );
    const { rerender } = render(ui(false));
    expect(screen.queryByTestId("probe")).toBeNull();

    await act(async () => {
      rerender(ui(true));
    });
    expect(screen.getByTestId("probe")).toBeTruthy();
    expect(onMount).toHaveBeenCalledTimes(1);

    await act(async () => {
      rerender(ui(false));
    });
    expect(screen.getByTestId("probe")).toBeTruthy();
    expect(onMount).toHaveBeenCalledTimes(1);
  });

  it("一开始就是打开的，直接挂载", async () => {
    await act(async () => {
      render(
        <MountOnFirstOpen open>
          <Probe onMount={() => {}} />
        </MountOnFirstOpen>,
      );
    });
    expect(screen.getByTestId("probe")).toBeTruthy();
  });
});
