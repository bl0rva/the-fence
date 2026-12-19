import { useMemo } from "react";
import { iconUrl, money, type GameData, type KeyItem } from "../data";
import type { Inventory } from "../inventory";
import type { CrewSync } from "../sync";
import { useLocal } from "../store";

type Show = "have" | "missing" | "all";
type Kind = "all" | "ID Card" | "Keycard" | "Room Key" | "Safe Key" | "Yacht Key";

const RARITY_COLOR: Record<KeyItem["rarity"], string> = {
  Uncommon: "#6fd3a0",
  Epic: "#b98cff",
  Legendary: "#f3c35b",
  Exotic: "#ff7a6b",
};
const KINDS: Kind[] = ["all", "ID Card", "Keycard", "Room Key", "Safe Key", "Yacht Key"];

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};

export default function KeysPage({ data, inv, sync }: { data: GameData; inv: Inventory; sync: CrewSync }) {
  const [show, setShow] = useLocal<Show>("fence.keys.show", "all");
  const [kind, setKind] = useLocal<Kind>("fence.keys.kind", "all");
  const crew = sync.crewId ? sync.members : [];

  const onHand = data.keys.filter((k) => inv.count(k.id) > 0);
  const handCount = onHand.reduce((a, k) => a + inv.count(k.id), 0);
  const handValue = onHand.reduce((a, k) => a + inv.count(k.id) * k.value, 0);
  const runsByKey = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of inv.runs) m[r.id] = (m[r.id] ?? 0) + 1;
    return m;
  }, [inv.runs]);

  const list = data.keys.filter((k) => {
    if (kind !== "all" && k.name !== kind) return false;
    if (show === "have") return inv.count(k.id) > 0;
    if (show === "missing") return inv.count(k.id) === 0;
    return true;
  });
  const last = inv.runs[inv.runs.length - 1];
  const lastKey = last && data.keysById.get(last.id);

  return (
    <section className="panel keys-page">
      <div className="col-head">
        <div>
          <h1 className="title">Keys</h1>
          <p className="sub">What you can run right now. Scan your bag or storage to fill it in, then hit Runnin' It when you take a key out.</p>
        </div>
        <div className="filters">
          <div className="seg">
            {(["all", "have", "missing"] as Show[]).map((s) => (
              <button key={s} className={show === s ? "on" : ""} onClick={() => setShow(s)}>
                {s === "all" ? "All" : s === "have" ? "On hand" : "Don't have"}
              </button>
            ))}
          </div>
          <select value={kind} onChange={(e) => setKind(e.target.value as Kind)} aria-label="Key type">
            {KINDS.map((k) => (
              <option key={k} value={k}>{k === "all" ? "All key types" : `${k}s`}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="keys-stats">
        <div className="stat">
          <span className="stat-value">{handCount}</span>
          <span className="stat-label">Keys on hand</span>
        </div>
        <div className="stat">
          <span className="stat-value">{onHand.length} / {data.keys.length}</span>
          <span className="stat-label">Different keys</span>
        </div>
        <div className="stat">
          <span className="stat-value lime">{money(handValue)}</span>
          <span className="stat-label">Sell value on hand</span>
        </div>
        <div className="stat">
          <span className="stat-value">{inv.runs.length}</span>
          <span className="stat-label">Keys run this wipe</span>
        </div>
      </div>

      {lastKey && (
        <div className="key-last">
          <img src={iconUrl(lastKey.id)} alt="" />
          <span>
            Last run: <strong>{lastKey.place}</strong> ({lastKey.name}), {ago(last.at)}
          </span>
          <button className="link-btn" onClick={inv.undoRun}>Undo</button>
        </div>
      )}

      {list.length === 0 && (
        <p className="muted pad">{show === "have" ? "No keys on hand. Scan your bag or storage on the Scan tab, or add them with +." : "Nothing here."}</p>
      )}

      <div className="key-grid">
        {list.map((k) => {
          const n = inv.count(k.id);
          const holders = crew.filter((m) => (m.items[k.id] ?? 0) > 0);
          return (
            <article key={k.id} className={n > 0 ? "key-card have" : "key-card"} style={{ ["--rar" as string]: RARITY_COLOR[k.rarity] }}>
              <div className="key-top">
                <div className="key-icon">
                  <img src={iconUrl(k.id)} alt="" loading="lazy" />
                </div>
                <div className="key-info">
                  <span className="key-place">{k.place}</span>
                  <span className="key-kind">
                    <i>{k.rarity}</i> {k.name}
                  </span>
                </div>
              </div>
              <p className="key-desc">{k.desc}</p>
              <div className="key-meta">
                <span>{money(k.value)}</span>
                {runsByKey[k.id] ? <span className="muted">Run {runsByKey[k.id]}× this wipe</span> : null}
              </div>
              {holders.length > 0 && (
                <div className="key-crew">Crew: {holders.map((m) => `${m.name || "Unnamed"} ×${m.items[k.id]}`).join(", ")}</div>
              )}
              <div className="key-actions">
                <div className="stepper">
                  <button onClick={() => inv.set(k.id, n - 1)} disabled={n === 0} aria-label={`One fewer ${k.place} key`}>−</button>
                  <span>{n}</span>
                  <button onClick={() => inv.set(k.id, n + 1)} aria-label={`One more ${k.place} key`}>+</button>
                </div>
                <button className="run-btn" disabled={n === 0} onClick={() => inv.runKey(k.id)}>
                  Runnin' It
                </button>
              </div>
            </article>
          );
        })}
      </div>
      <p className="hint">Runnin' It takes the key off your count, since it gets used or lost on the run either way. NEW WIPE clears the run log. Key info from MetaForge.</p>
    </section>
  );
}
