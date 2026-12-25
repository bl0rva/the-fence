import { useState } from "react";
import { TIERS, iconUrl, money, setNickname, type Collection, type GameData } from "./data";
import type { Inventory } from "./inventory";
import { SLOTS, type Slot, type TableEntry, type TableState } from "./tableTrack";

const rewardOf = (c: Collection) => TIERS.find((t) => t.tier === c.tier)!.reward;

/** How many of an item you have for the set on the table: logged in the tracker, or already placed. */
function haveFor(e: TableEntry, item: { id: string; quantity: number }, inv: Inventory) {
  return e.placed.includes(item.id) ? item.quantity : Math.min(item.quantity, inv.count(item.id));
}

/** Sets on your table that you can pack now. */
export function readySets(table: TableState, data: GameData, inv: Inventory): number[] {
  return SLOTS.flatMap(({ slot }) => {
    const e = table[slot];
    if (!e || e.packed) return [];
    return data.catalog.collections[e.set].items.every((i) => haveFor(e, i, inv) >= i.quantity) ? [e.set] : [];
  });
}

/** What the pop-out window shows about your collection table: the set on each tab. */
export default function TableView({
  data,
  inv,
  table,
  lastPacked,
  onPack,
  onUndo,
  onPick,
}: {
  data: GameData;
  inv: Inventory;
  table: TableState;
  lastPacked: Collection | null;
  onPack: (c: Collection) => void;
  onUndo: () => void;
  onPick: (slot: Slot, set: number | null) => void;
}) {
  const [asking, setAsking] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const { collections } = data.catalog;
  const known = SLOTS.filter(({ slot }) => table[slot]);
  const unread = SLOTS.filter(({ slot }) => !table[slot]);

  return (
    <div className="tv">
      {lastPacked && inv.packed[inv.packed.length - 1] === lastPacked.id && (
        <p className="tv-done">
          <span>
            {setNickname(lastPacked.id)} packed, <b>{money(rewardOf(lastPacked))}</b>. Its items are off your tracker.
          </span>
          <button onClick={onUndo}>Undo</button>
        </p>
      )}
      {known.length === 0 && (
        <p className="mini-line tv-empty">Open your collection table in game and click through its tabs. The set on each tab shows up here.</p>
      )}
      {known.map(({ slot, label }) => {
        const e = table[slot]!;
        const c = collections[e.set];
        const missing = c.items.map((i) => ({ ...i, left: i.quantity - haveFor(e, i, inv) })).filter((i) => i.left > 0);
        return (
          <div key={slot} className={`tv-row ${c.tier}`}>
            <div className="tv-head">
              <strong>{setNickname(c.id)}</strong>
              <em>{label}</em>
              <span>{money(rewardOf(c))}</span>
            </div>
            {e.packed ? (
              <p className="mini-line muted">Packed. Open this tab in game to read the next set.</p>
            ) : missing.length > 0 ? (
              missing.map((i) => {
                const origins = data.origins[i.id] ?? [];
                const from = origins.find((o) => o.guaranteed) ?? origins[0];
                return (
                  <div className="tv-need" key={i.id}>
                    <img src={iconUrl(i.id)} alt="" />
                    <p>
                      <b>
                        Need {data.itemsById.get(i.id)?.name}
                        {i.quantity > 1 ? ` ×${i.left}` : ""}
                      </b>
                      {from && <span>{from.label}</span>}
                    </p>
                  </div>
                );
              })
            ) : asking === c.id ? (
              <>
                <p className="mini-line">Packed it in game? This takes its items off your tracker.</p>
                <div className="tv-ask">
                  <button
                    className="primary"
                    onClick={() => {
                      onPack(c);
                      setAsking(null);
                    }}
                  >
                    Yes, packed
                  </button>
                  <button className="primary ghost" onClick={() => setAsking(null)}>
                    Not yet
                  </button>
                </div>
              </>
            ) : (
              <button className="primary wide" onClick={() => setAsking(c.id)}>
                ✓ Pack it now
              </button>
            )}
          </div>
        );
      })}
      {known.length > 0 && unread.length > 0 && <p className="mini-line muted">Not read yet: {unread.map((s) => s.label).join(", ")}</p>}
      <button className="tv-edit" aria-expanded={editing} onClick={() => setEditing(!editing)}>
        {editing ? "Done" : "Set the table by hand"}
      </button>
      {editing &&
        SLOTS.map(({ slot, label }) => (
          <label key={slot} className="tv-pick">
            {label}
            <select value={table[slot]?.set ?? ""} onChange={(ev) => onPick(slot, ev.target.value === "" ? null : Number(ev.target.value))}>
              <option value="">Not known</option>
              {collections
                .filter((c) => c.slot === slot)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {setNickname(c.id)}
                  </option>
                ))}
            </select>
          </label>
        ))}
    </div>
  );
}
