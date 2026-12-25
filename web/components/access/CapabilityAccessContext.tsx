"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { Capability } from "@/lib/capability-routes";
import { fetchAuthStatus } from "@/lib/auth";
import { listLLMOptions } from "@/lib/llm-options";

type CapabilityAccessValue = {
  /** True until the first access probe resolves. */
  loading: boolean;
  /** Admins manage the catalog directly and are never gated. */
  isAdmin: boolean;
  /** Whether the current user has at least one usable LLM model. */
  hasLlm: boolean;
  /** Whether the current user may use a gated capability. */
  has: (capability: Capability) => boolean;
  /** Re-probe access (used on tab focus to pick up mid-session grant changes). */
  refresh: () => Promise<void>;
};

// A missing provider must not imply model access.
const DEFAULT_VALUE: CapabilityAccessValue = {
  loading: false,
  isAdmin: false,
  hasLlm: false,
  has: () => false,
  refresh: async () => {},
};

const CapabilityAccessContext =
  createContext<CapabilityAccessValue>(DEFAULT_VALUE);

export function useCapabilityAccess(): CapabilityAccessValue {
  return useContext(CapabilityAccessContext);
}

/** The server answered, and the answer is no. */
function isRefusal(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return status === 401 || status === 403;
}

export function CapabilityAccessProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [isAdmin, setIsAdmin] = useState(false);
  const [hasLlm, setHasLlm] = useState(false);
  const [loading, setLoading] = useState(true);
  // The account the last answer was about, once one arrived.
  const knownAccountRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    let account: string | null = knownAccountRef.current;
    try {
      // Resolve role before requesting the safe account-specific catalog.
      const auth = await fetchAuthStatus();
      if (!auth) throw new Error("Account access unavailable");
      account = auth.enabled
        ? auth.authenticated
          ? (auth.user_id ?? auth.username ?? null)
          : null
        : "local";
      if (!auth.enabled || auth.is_admin || auth.role === "admin") {
        setIsAdmin(true);
        setHasLlm(true);
        knownAccountRef.current = account;
        return;
      }
      setIsAdmin(false);
      // Non-admins: their grant-filtered LLM options decide access.
      const { options } = await listLLMOptions({ force: true });
      setHasLlm(options.length > 0);
      knownAccountRef.current = account;
    } catch (error) {
      // Refused, nobody has been let in yet, or someone else is signed in now:
      // closed. Otherwise this is a phone coming back before its network does,
      // and the open conversation stays until the check gets through.
      if (!isRefusal(error) && account !== null && account === knownAccountRef.current) return;
      knownAccountRef.current = null;
      setIsAdmin(false);
      setHasLlm(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Re-check when the user returns to the tab. This is what surfaces a
  // mid-session revocation (admin removed the grant while the tab was open)
  // without any polling — the next focus re-reads access and locks the UI.
  useEffect(() => {
    const onFocus = () => void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const has = useCallback(
    (_capability: Capability): boolean => {
      // Only LLM is gated today. Admins and the pre-load window are never gated.
      if (loading) return false;
      if (isAdmin) return true;
      return hasLlm;
    },
    [isAdmin, loading, hasLlm],
  );

  return (
    <CapabilityAccessContext.Provider
      value={{ loading, isAdmin, hasLlm, has, refresh }}
    >
      {children}
    </CapabilityAccessContext.Provider>
  );
}
