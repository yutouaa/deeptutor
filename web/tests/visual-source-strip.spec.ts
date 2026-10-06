import { describe, expect, it } from "vitest";
import { safeVisualUrl, selectVisualSourceItems } from "@/features/chat/trace/visual-source";

const origin = "https://study.example";

describe("visual source safety and flattening", () => {
  it("accepts only same-origin knowledge-base asset URLs", () => {
    expect(safeVisualUrl("/api/knowledge-bases/math/visual-assets/a", origin)).toBe(
      `${origin}/api/knowledge-bases/math/visual-assets/a`,
    );
    expect(safeVisualUrl("https://evil.example/a", origin)).toBeNull();
    expect(safeVisualUrl("//evil.example/a", origin)).toBeNull();
    expect(safeVisualUrl("/static/a.png", origin)).toBeNull();
  });

  it("flattens nested assets and drops empty or failed images", () => {
    const good = `${origin}/api/knowledge-bases/math/visual-assets/good`;
    const items = selectVisualSourceItems(
      [
        {
          title: "题目",
          visual_assets: [
            { visual_asset_url: "/api/knowledge-bases/math/visual-assets/good", page_number: 2 },
            { visual_asset_url: "" },
          ],
        },
        { title: "无图" },
      ],
      origin,
      new Set([good]),
    );
    expect(items).toEqual([]);
  });

  it("returns each valid nested visual item for rendering", () => {
    const items = selectVisualSourceItems(
      [
        {
          title: "题目",
          visual_assets: [
            { visual_asset_url: "/api/knowledge-bases/math/visual-assets/a", page_number: 1 },
            { visual_asset_url: "/api/knowledge-bases/math/visual-assets/b", page_number: 3 },
          ],
        },
      ],
      origin,
    );
    expect(items).toHaveLength(2);
    expect(items.map((item) => item.row.page_number)).toEqual([1, 3]);
  });
});
