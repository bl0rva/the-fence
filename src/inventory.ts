import { useCallback, useEffect, useState } from "react";

const KEY = "robrun.inventory.v1";

export interface Inventory {
  counts: Record<string, number>;
  count: (id: string) => number;
  set: (id: string, n: number) => void;
  clear: () => void;
  /** Cargo packed and not sold yet: one set id per crate (a set can be packed many times). */
  packed: number[];
  /** Pack a finished set into cargo: takes the amounts it uses out of your counts. */
  pack: (setId: number, items: { id: string; quantity: number }[]) => void;
  /** Undo the last pack: puts its items back. */
  unpackLast: (items: (setId: number) => { id: string; quantity: number }[]) => void;
  /** The packed cargo got sold: clears the packed list. */
  sell: () => void;
  /** Keys taken into a run this wipe (used or lost either way), newest last. */
  runs: KeyRun[];
  /** Taking a key into a run: one fewer on hand, logged. */
  runKey: (id: string) => void;
  /** Undo the last key run: puts the key back. */
  undoRun: () => void;
}

export interface KeyRun {
  id: string;
  at: number;
}

const RUNS_KEY = "fence.keyRuns";

const PACKED_KEY = "fence.packed";

function load(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function useInventory(): Inventory {
  const [counts, setCounts] = useState<Record<string, number>>(load);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(counts));
  }, [counts]);

  const count = useCallback((id: string) => counts[id] ?? 0, [counts]);
  const set = useCallback((id: string, n: number) => {
    setCounts((c) => {
      const next = { ...c };
      if (n > 0) next[id] = n;
      else delete next[id];
      return next;
    });
  }, []);
  const [packed, setPacked] = useState<number[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(PACKED_KEY) ?? "[]");
    } catch {
      return [];
    }
  });
  useEffect(() => {
    localStorage.setItem(PACKED_KEY, JSON.stringify(packed));
  }, [packed]);

  const shift = (items: { id: string; quantity: number }[], sign: 1 | -1) =>
    setCounts((c) => {
      const next = { ...c };
      for (const i of items) {
        const n = (next[i.id] ?? 0) + sign * i.quantity;
        if (n > 0) next[i.id] = n;
        else delete next[i.id];
      }
      return next;
    });
  const pack = useCallback((setId: number, items: { id: string; quantity: number }[]) => {
    shift(items, -1);
    setPacked((p) => [...p, setId]);
  }, []);
  const unpackLast = useCallback(
    (items: (setId: number) => { id: string; quantity: number }[]) => {
      if (!packed.length) return;
      shift(items(packed[packed.length - 1]), 1);
      setPacked((p) => p.slice(0, -1));
    },
    [packed],
  );
  const sell = useCallback(() => setPacked([]), []);

  const [runs, setRuns] = useState<KeyRun[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(RUNS_KEY) ?? "[]");
    } catch {
      return [];
    }
  });
  useEffect(() => {
    localStorage.setItem(RUNS_KEY, JSON.stringify(runs));
  }, [runs]);
  const runKey = useCallback((id: string) => {
    shift([{ id, quantity: 1 }], -1);
    setRuns((r) => [...r, { id, at: Date.now() }]);
  }, []);
  const undoRun = useCallback(() => {
    if (!runs.length) return;
    shift([{ id: runs[runs.length - 1].id, quantity: 1 }], 1);
    setRuns((r) => r.slice(0, -1));
  }, [runs]);

  const clear = useCallback(() => {
    setCounts({});
    setPacked([]);
    setRuns([]);
  }, []);

  return { counts, count, set, clear, packed, pack, unpackLast, sell, runs, runKey, undoRun };
}
