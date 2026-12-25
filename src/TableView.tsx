import { useState } from "react";
import { TIERS, iconUrl, money, progressOf, setNickname, type Collection, type GameData } from "./data";
import type { Inventory } from "./inventory";

const rewardOf = (c: Collection) => TIERS.find((t) => t.tier === c.tier)!.reward;

/** Sets you can pack now (best paid first) and the ones that are a single item type short. */
function tableSets(data: GameData, count: (id: string) => number) {
  const ready: Collection[] = [];
  const close: { c: Collection; id: string; left: number }[] = [];
  for (const c of data.catalog.collections) {
    if (progressOf(c, count).complete) {
      ready.push(c);
      continue;
    }
    const short = c.items.filter((i) => count(i.id) < i.quantity);
    if (short.length === 1) close.push({ c, id: short[0].id, left: short[0].quantity - count(short[0].id) });
  }
  ready.sort((a, b) => rewardOf(b) - rewardOf(a) || a.id - b.id);
  close.sort((a, b) => rewardOf(b.c) - rewardOf(a.c) || a.left - b.left);
  return { ready, close };
}

/** What the pop-out window shows while you stand at the collection table. */
export default function TableView({ data, inv, onPack, onUndo }: { data: GameData; inv: Inventory; onPack: (c: Collection) => void; onUndo: () => void }) {
  const [asking, setAsking] = useState<number | null>(null);
  const [last, setLast] = useState<Collection | null>(null);
  const { ready, close } = tableSets(data, inv.count);
  const canUndo = last != null && inv.packed[inv.packed.length - 1] === last.id;

  return (
    <div className="tv">
      {canUndo && (
        <p className="tv-done">
          <span>
            {setNickname(last.id)} packed, <b>{money(rewardOf(last))}</b>
          </span>
          <button
            onClick={() => {
              onUndo();
              setLast(null);
            }}
          >
            Undo
          </button>
        </p>
      )}
      <h4>Ready to pack</h4>
      {ready.length === 0 && <p className="muted mini-line">No full set logged yet.</p>}
      {ready.map((c) => (
        <div key={c.id} className={`tv-row ${c.tier}`}>
          <TvHead c={c} />
          <div className="tv-icons">
            {c.items.map((i) => (
              <span key={i.id} title={data.itemsById.get(i.id)?.name}>
                <img src={iconUrl(i.id)} alt={data.itemsById.get(i.id)?.name ?? ""} />
                {i.quantity > 1 && <small>×{i.quantity}</small>}
              </span>
            ))}
          </div>
          {asking === c.id ? (
            <>
              <p className="mini-line">Packed it in game? This takes its items off your tracker.</p>
              <div className="tv-ask">
                <button
                  className="primary"
                  onClick={() => {
                    onPack(c);
                    setLast(c);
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
      ))}
      {close.length > 0 && <h4>One item short</h4>}
      {close.map(({ c, id, left }) => {
        const origins = data.origins[id] ?? [];
        const from = origins.find((o) => o.guaranteed) ?? origins[0];
        return (
          <div key={c.id} className={`tv-row ${c.tier}`}>
            <TvHead c={c} />
            <div className="tv-need">
              <img src={iconUrl(id)} alt="" />
              <p>
                <b>
                  Need {data.itemsById.get(id)?.name}
                  {left > 1 ? ` ×${left}` : ""}
                </b>
                {from && <span>{from.label}</span>}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TvHead({ c }: { c: Collection }) {
  return (
    <div className="tv-head">
      <strong>{setNickname(c.id)}</strong>
      <span>{money(rewardOf(c))}</span>
    </div>
  );
}
