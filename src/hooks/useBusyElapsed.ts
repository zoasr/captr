import { useEffect, useReducer, useRef, useState } from "react";

export type BusyElapsed = {
  /** Live elapsed while `busyKey` is active, null when idle. */
  elapsedMs: number | null;
  /** Frozen duration of the last busy phase that ended (or was replaced). */
  lastMs: number | null;
  /** Key of the last completed phase, to label `lastMs` correctly. */
  lastKey: string | null;
};

/**
 * Elapsed clock for one busy phase at a time. When `busyKey` changes the
 * previous phase freezes into `lastMs`; the new phase starts at 0. Ticks at
 * 100ms only while busy so idle renders are not woken up every frame.
 */
export function useBusyElapsed(busyKey: string | null): BusyElapsed {
  const startRef = useRef<{ key: string; at: number } | null>(null);
  const [last, setLast] = useState<{ key: string; ms: number } | null>(null);
  const [, tick] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const now = Date.now();
    const current = startRef.current;
    if (busyKey) {
      if (current && current.key !== busyKey) setLast({ key: current.key, ms: now - current.at });
      if (!current || current.key !== busyKey) startRef.current = { key: busyKey, at: now };
    } else if (current) {
      setLast({ key: current.key, ms: now - current.at });
      startRef.current = null;
    }
  }, [busyKey]);

  useEffect(() => {
    if (!busyKey) return;
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [busyKey]);

  const elapsedMs =
    busyKey && startRef.current?.key === busyKey ? Date.now() - startRef.current.at : null;
  return { elapsedMs, lastMs: last?.ms ?? null, lastKey: last?.key ?? null };
}
