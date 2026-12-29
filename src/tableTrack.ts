// Remembers which sets are on your collection table, one per tab, from what the scan reads.
import { useCallback, useEffect, useRef } from "react";
import { progressOf, type Collection, type GameData } from "./data";
import type { TableRead } from "./detect/table";
import { TABLE_KEY, type Inventory } from "./inventory";
import { useLocal } from "./store";

export type Slot = Collection["slot"];
export const SLOTS: { slot: Slot; label: string }[] = [
  { slot: "basic", label: "Basic" },
  { slot: "additional", label: "Additional" },
  { slot: "purple", label: "Special" },
  { slot: "gold", label: "Unique" },
];

export interface TableEntry {
  set: number;
  /** items already placed on the table in game */
  placed: string[];
  /** packed, and the tab's next set hasn't been read yet */
  packed?: boolean;
}
export type TableState = Partial<Record<Slot, TableEntry>>;

/** What a new look at the table changes: the new state, and the set that got packed, if any. */
export function nextTable(state: TableState, read: TableRead, sets: Collection[], count: (id: string) => number): { state: TableState; packed: Collection | null } {
  const set = sets[read.set];
  // with three tabs, Basic and Additional sets share the first one
  const shared: Slot[] = read.tabs === 3 && (set.slot === "basic" || set.slot === "additional") ? ["basic", "additional"] : [set.slot];
  const next = { ...state };
  const old = shared.map((s) => state[s]).filter((e): e is TableEntry => e != null);
  for (const s of shared) delete next[s];
  next[set.slot] = { set: set.id, placed: read.placed };
  let packed: Collection | null = null;
  for (const e of old) {
    const was = sets[e.set];
    const allPlaced = was.items.every((i) => e.placed.includes(i.id));
    // the same set can come up again: then a full table is suddenly empty
    const replaced = e.set !== set.id || (allPlaced && read.placed.length === 0);
    // marked as packed just before pressing PACK in game: the full table is still the old one
    if (e.packed && e.set === set.id && was.items.every((i) => read.placed.includes(i.id))) next[set.slot]!.packed = true;
    if (replaced && !e.packed && (allPlaced || progressOf(was, count).complete)) packed = was;
  }
  return { state: next, packed };
}

export function useTable(data: GameData, inv: Inventory) {
  const [table, setTable] = useLocal<TableState>(TABLE_KEY, {});
  const ref = useRef(table);
  const invRef = useRef(inv);
  useEffect(() => {
    ref.current = table;
    invRef.current = inv;
  }, [table, inv]);
  const save = useCallback(
    (t: TableState) => {
      if (JSON.stringify(t) === JSON.stringify(ref.current)) return;
      ref.current = t;
      setTable(t);
    },
    [setTable],
  );

  /** Takes in one look at the table. Returns the set that was packed since the last look. */
  const see = useCallback(
    (read: TableRead): Collection | null => {
      const r = nextTable(ref.current, read, data.catalog.collections, invRef.current.count);
      save(r.state);
      return r.packed;
    },
    [data, save],
  );
  const pick = useCallback(
    (slot: Slot, set: number | null) => {
      const t = { ...ref.current };
      if (set == null) delete t[slot];
      else t[slot] = { set, placed: [] };
      save(t);
    },
    [save],
  );
  const markPacked = useCallback(
    (set: number, packed: boolean) => {
      const t = { ...ref.current };
      for (const { slot } of SLOTS) if (t[slot]?.set === set) t[slot] = { ...t[slot]!, packed };
      save(t);
    },
    [save],
  );
  return { table, see, pick, markPacked };
}
