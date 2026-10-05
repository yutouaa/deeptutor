export type VisualSourceRecord = Record<string, unknown>;

export type VisualSourceItem = {
  source: VisualSourceRecord;
  row: VisualSourceRecord;
  url: string;
};

/** Accept only backend-issued same-origin knowledge-base asset URLs. */
export function safeVisualUrl(value: unknown, origin: string): string | null {
  if (typeof value !== "string" || !value.trim() || !value.startsWith("/")) {
    return null;
  }
  try {
    const parsed = new URL(value, origin);
    if (parsed.origin !== origin || !parsed.pathname.startsWith("/api/knowledge-bases/")) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/** Flatten top-level and nested visual sources, dropping malformed URLs. */
export function selectVisualSourceItems(
  sources: VisualSourceRecord[],
  origin: string,
  failedUrls: ReadonlySet<string> = new Set(),
): VisualSourceItem[] {
  return sources.flatMap((source) => {
    const nested = Array.isArray(source.visual_assets) ? source.visual_assets : [];
    const rows = nested.length > 0 ? nested : [source];
    return rows
      .filter((row): row is VisualSourceRecord => Boolean(row && typeof row === "object"))
      .map((row) => ({ source, row, url: safeVisualUrl(row.visual_asset_url, origin) }))
      .filter((item): item is VisualSourceItem =>
        item.url !== null && !failedUrls.has(item.url),
      );
  });
}
