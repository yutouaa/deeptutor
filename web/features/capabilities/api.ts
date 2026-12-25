import { apiFetch, apiUrl } from "@/lib/api";
import { readClientCache, withClientCache } from "@/lib/client-cache";

import {
  parseCapabilityCatalogPayload,
  type CapabilityDescriptor,
} from "./model";

const CATALOG_CACHE_KEY = "capabilities:catalog";

/** What the last load answered, if it is still in memory. */
export function peekCapabilityCatalog(): CapabilityDescriptor[] | undefined {
  return readClientCache<CapabilityDescriptor[]>(CATALOG_CACHE_KEY, { stale: true });
}

export async function fetchCapabilityCatalog(options?: {
  force?: boolean;
}): Promise<CapabilityDescriptor[]> {
  return withClientCache(
    CATALOG_CACHE_KEY,
    async () => {
      const response = await apiFetch(apiUrl("/api/capabilities/registered"));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return parseCapabilityCatalogPayload(await response.json());
    },
    { force: options?.force, ttlMs: 300_000 },
  );
}
