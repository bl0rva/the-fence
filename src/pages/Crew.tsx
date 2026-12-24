import { useMemo, useState } from "react";
import { iconUrl, progressOf, setNickname, type GameData } from "../data";
import type { Inventory } from "../inventory";
import { Icon } from "../Icons";
import { useLocal } from "../store";
import { usePhone } from "../usePhone";
import { newCrewCode, syncAvailable, type CrewSync } from "../sync";

interface Member {
  name: string;
  items: Record<string, number>;
  at: number;
}

export default function CrewPage({ data, inv, sync }: { data: GameData; inv: Inventory; sync: CrewSync }) {
  const [name] = useLocal("fence.name", "");
  const crew = useMemo<Member[]>(() => sync.members.map((m) => ({ name: m.name, items: m.items, at: m.at })), [sync.members]);
  const nameSpot = usePhone() ? "under More" : "in the top bar";
  const [joinCode, setJoinCode] = useState("");
  const [crewCopied, setCrewCopied] = useState(false);
  const [msg, setMsg] = useState("");
  const hasName = name.trim().length > 0;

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
      {syncAvailable && (
        <section className="panel live-crew">
          <div>
            <h1 className="title">
              Crew{" "}
              {sync.crewId && <span className={`live-dot ${sync.status}`}>{sync.status === "live" ? "LIVE" : sync.status === "error" ? "OFFLINE" : "CONNECTING"}</span>}
            </h1>
            <p className="sub">
              {sync.crewId
                ? `Everyone in your crew sees each other's items update as you play. ${sync.members.length ? `${sync.members.length} other member${sync.members.length > 1 ? "s" : ""} connected.` : "Share the code below so friends can join."}`
                : "Start a crew and share its code, or join a friend's. Your items then update for everyone automatically."}
            </p>
            {sync.error && <p className="hint err">Sync problem: {sync.error}</p>}
            {msg && <p className="hint">{msg}</p>}
          </div>
          {sync.crewId ? (
            <div className="code-box">
              <label>Crew code{hasName ? "" : ` (set your name ${nameSpot} so friends know who you are)`}</label>
              <div className="code-row">
                <input readOnly value={sync.crewId} onFocus={(e) => e.target.select()} aria-label="Crew code" />
                <button
                  className="primary"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(sync.crewId);
                      setCrewCopied(true);
                      setTimeout(() => setCrewCopied(false), 2000);
                    } catch {
                      setMsg("Copy was blocked. Select the code and press Ctrl+C.");
                    }
                  }}
                >
                  <Icon name="copy" /> {crewCopied ? "Copied" : "Copy"}
                </button>
                <button className="ghost" onClick={sync.leave}>
                  Leave
                </button>
              </div>
            </div>
          ) : (
            <div className="code-box">
              <div className="code-row">
                <button className="primary" disabled={!hasName} onClick={() => sync.join(newCrewCode())}>
                  <Icon name="plus" /> Start a crew
                </button>
              </div>
              {!hasName && <p className="hint err">Set your name {nameSpot} first, so your crew knows who you are.</p>}
              <label>Or join with a crew code</label>
              <div className="code-row">
                <input
                  value={joinCode}
                  placeholder="16-character code"
                  onChange={(e) => setJoinCode(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && hasName && joinCode.trim().length >= 12 && sync.join(joinCode)}
                />
                <button className="primary" disabled={!hasName || joinCode.replace(/[^a-z0-9]/gi, "").length < 12} onClick={() => sync.join(joinCode)}>
                  Join
                </button>
              </div>
            </div>
          )}
        </section>
      )}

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
                      <span className="live-dot live" title="Live">●</span>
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
