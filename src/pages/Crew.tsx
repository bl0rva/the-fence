import { useMemo, useState } from "react";
import { iconUrl, progressOf, setNickname, type GameData } from "../data";
import type { Inventory } from "../inventory";
import { Icon } from "../Icons";
import { useLocal } from "../store";

interface Member {
  name: string;
  items: Record<string, number>;
  at: number;
}

// A crew code packs your item counts by catalogue position: "FENCE1.<name>.<base64>"
function encode(name: string, counts: Record<string, number>, ids: string[]): string {
  const bytes = new Uint8Array(ids.length);
  ids.forEach((id, i) => (bytes[i] = Math.min(255, counts[id] ?? 0)));
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return `FENCE1.${encodeURIComponent(name || "Friend")}.${btoa(s).replace(/=+$/, "")}`;
}

function decode(code: string, ids: string[]): Member | null {
  const m = code.trim().match(/^FENCE1\.([^.]*)\.([A-Za-z0-9+/]+)$/);
  if (!m) return null;
  try {
    const raw = atob(m[2]);
    const items: Record<string, number> = {};
    for (let i = 0; i < Math.min(raw.length, ids.length); i++) if (raw.charCodeAt(i)) items[ids[i]] = raw.charCodeAt(i);
    return { name: decodeURIComponent(m[1]) || "Friend", items, at: Date.now() };
  } catch {
    return null;
  }
}

export default function CrewPage({ data, inv }: { data: GameData; inv: Inventory }) {
  const ids = useMemo(() => data.catalog.items.map((i) => i.id), [data]);
  const [name] = useLocal("fence.name", "");
  const [crew, setCrew] = useLocal<Member[]>("fence.crew", []);
  const [paste, setPaste] = useState("");
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const myCode = encode(name, inv.counts, ids);

  const add = () => {
    const m = decode(paste, ids);
    if (!m) return setMsg("That doesn't look like a crew code. It starts with FENCE1.");
    setCrew((c) => [...c.filter((x) => x.name !== m.name), m]);
    setPaste("");
    setMsg(`Added ${m.name}.`);
  };

  // What each friend can hand you, best first: items that finish a set come first.
  const tips = useMemo(() => {
    const out: { from: string; item: string; set: number; finishes: boolean; toMe: boolean }[] = [];
    const sets = data.catalog.collections;
    const consider = (giver: Member | null, takerCount: (id: string) => number, giverName: string, toMe: boolean) => {
      const giverCount = (id: string) => (giver ? giver.items[id] ?? 0 : inv.count(id));
      for (const c of sets) {
        const p = progressOf(c, takerCount);
        if (p.complete) continue;
        const missing = c.items.filter((i) => takerCount(i.id) < i.quantity);
        for (const ri of missing) {
          const short = ri.quantity - takerCount(ri.id);
          if (giverCount(ri.id) >= short) out.push({ from: giverName, item: ri.id, set: c.id, finishes: missing.length === 1, toMe });
        }
      }
    };
    for (const m of crew) {
      consider(m, inv.count, m.name, true);
      consider(null, (id) => m.items[id] ?? 0, m.name, false);
    }
    return out.sort((a, b) => Number(b.finishes) - Number(a.finishes));
  }, [crew, data, inv]);

  const needed = useMemo(
    () =>
      data.catalog.items.filter((it) =>
        it.collections.some((cid) => {
          const c = data.catalog.collections[cid];
          const q = c.items.find((i) => i.id === it.id)!.quantity;
          return inv.count(it.id) < q && !progressOf(c, inv.count).complete;
        }),
      ),
    [data, inv],
  );

  return (
    <div className="crew">
      <section className="panel crew-codes">
        <div>
          <h1 className="title">Crew</h1>
          <p className="sub">
            Swap crew codes with your friends to see who holds what, and who can pass you the piece that finishes a set. Codes are a snapshot: send a new one after a big haul.
          </p>
        </div>
        <div className="code-box">
          <label>Your crew code{name ? ` (${name})` : " (set your name in the bar above)"}</label>
          <div className="code-row">
            <input readOnly value={myCode} onFocus={(e) => e.target.select()} aria-label="Your crew code" />
            <button
              className="primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(myCode);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                } catch {
                  setMsg("Copy was blocked. Select the code and press Ctrl+C.");
                }
              }}
            >
              <Icon name="copy" /> {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <label>Add a friend's code</label>
          <div className="code-row">
            <input value={paste} placeholder="FENCE1.BIGGY.…" onChange={(e) => setPaste(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
            <button className="primary" onClick={add}>
              <Icon name="plus" /> Add
            </button>
          </div>
          {msg && <p className="hint">{msg}</p>}
        </div>
      </section>

      {crew.length > 0 && (
        <section className="panel">
          <h2 className="h2">Trade tips</h2>
          {tips.length === 0 && <p className="muted">Nobody holds what the others are missing right now.</p>}
          <ul className="tips">
            {tips.slice(0, 30).map((t, i) => {
              const it = data.itemsById.get(t.item)!;
              return (
                <li key={i} className={t.finishes ? "finish" : ""}>
                  <span className={`slot sm ${it.tier} have`}>
                    <img src={iconUrl(t.item)} alt="" />
                  </span>
                  <span>
                    {t.toMe ? (
                      <>
                        <strong>{t.from}</strong> can give you the <strong>{it.name}</strong>
                      </>
                    ) : (
                      <>
                        You can give <strong>{t.from}</strong> the <strong>{it.name}</strong>
                      </>
                    )}{" "}
                    {t.finishes ? "to finish" : "for"} <em>{setNickname(t.set)}</em>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {crew.length > 0 && (
        <section className="panel">
          <h2 className="h2">Who holds what you still need</h2>
          <div className="scroll">
            <table className="crew-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>You</th>
                  {crew.map((m) => (
                    <th key={m.name}>
                      {m.name}{" "}
                      <button className="mini" onClick={() => setCrew((c) => c.filter((x) => x.name !== m.name))} aria-label={`Remove ${m.name}`}>
                        <Icon name="trash" size={14} />
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {needed.map((it) => (
                  <tr key={it.id}>
                    <td>
                      <span className="item-cell">
                        <img src={iconUrl(it.id)} alt="" />
                        <span className={`t-${it.tier}`}>{it.name}</span>
                      </span>
                    </td>
                    <td className="num">{inv.count(it.id) || "–"}</td>
                    {crew.map((m) => (
                      <td key={m.name} className={m.items[it.id] ? "num yes" : "num"}>
                        {m.items[it.id] || "–"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
