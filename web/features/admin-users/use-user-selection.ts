"use client";

import { useCallback, useMemo, useState } from "react";

/**
 * The accounts ticked for a batch delete. Names no longer in `usernames` (deleted, or gone
 * after a reload) drop out by themselves, so the batch never names an account that is not there.
 */
export function useUserSelection(usernames: readonly string[]) {
  const [selected, setSelected] = useState<string[]>([]);
  const [seenUsernames, setSeenUsernames] = useState(usernames);

  // Adjust during render instead of in an effect: the list changed, so drop what is gone
  // before anything is drawn with a stale batch (https://react.dev/learn/you-might-not-need-an-effect).
  if (seenUsernames !== usernames) {
    setSeenUsernames(usernames);
    const present = new Set(usernames);
    const retained = selected.filter((username) => present.has(username));
    if (retained.length !== selected.length) setSelected(retained);
  }

  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const toggle = useCallback((username: string) => {
    setSelected((current) =>
      current.includes(username) ? current.filter((item) => item !== username) : [...current, username],
    );
  }, []);

  /** Tick every name in `names`, or untick them all when `select` is false. */
  const setMany = useCallback((names: readonly string[], select: boolean) => {
    const set = new Set(names);
    setSelected((current) =>
      select
        ? [...current, ...names.filter((name) => !current.includes(name))]
        : current.filter((username) => !set.has(username)),
    );
  }, []);

  const clear = useCallback(() => setSelected([]), []);

  /** After a batch: keep only the names that failed, so they can be retried. */
  const keepOnly = useCallback((names: ReadonlySet<string>) => {
    setSelected((current) => current.filter((username) => names.has(username)));
  }, []);

  return { selected, selectedSet, toggle, setMany, clear, keepOnly };
}
