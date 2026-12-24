import { useEffect, useMemo, useRef, useState } from "react";
import { TIERS, progressOf, type GameData } from "./data";
import type { Inventory } from "./inventory";

/** How many sets are ready or packed, and what they're worth. */
export function useStats(data: GameData, inv: Inventory) {
  return useMemo(() => {
    const cs = data.catalog.collections;
    const reward = (id: number) => TIERS.find((t) => t.tier === cs[id].tier)!.reward;
    const ready = cs.filter((c) => progressOf(c, inv.count).complete);
    const tier = (t: string) => ({
      done: ready.filter((c) => c.tier === t).length,
      all: cs.filter((c) => c.tier === t).length,
    });
    return {
      ready: ready.length,
      readyValue: ready.reduce((a, c) => a + reward(c.id), 0),
      packed: inv.packed.length,
      packedValue: inv.packed.reduce((a, id) => a + reward(id), 0),
      basic: tier("basic"),
      purple: tier("purple"),
      gold: tier("gold"),
    };
  }, [data, inv.count, inv.packed]);
}

/** A button that asks once more: the first press arms it for 4 seconds, the second runs the action. */
export function useArmed(action: () => void): [boolean, () => void] {
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const press = () => {
    clearTimeout(timer.current);
    if (armed) action();
    else timer.current = setTimeout(() => setArmed(false), 4000);
    setArmed(!armed);
  };
  return [armed, press];
}
