import { useEffect, useMemo, useState } from "react";
import { dataUrl, money } from "../data";
import { UNLOCKED_KEY, useLocal } from "../store";

interface Node {
  id: string;
  name: string;
  category: string;
  tier: number;
  cost: number;
  requires: string[];
  rarity: number;
}
interface Shipments {
  source: string;
  categories: { id: string; label: string }[];
  nodes: Node[];
  vehicles: {
    source: string;
    share: number;
    cars: Record<string, number>;
    helicopters: Record<string, number>;
    properties: { source: string; settlement: number[]; plot: number[] };
  };
  atlas: { file: string; size: number; columns: number };
}

const YEAR = 500_000;
const MAX_YEARS = 40;
const pretty = (id: string) => id.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export default function SentencePage() {
  const [d, setD] = useState<Shipments | null>(null);
  const [cat, setCat] = useLocal("fence.sent.cat", "documents");
  const [unlocked, setUnlocked] = useLocal<string[]>(UNLOCKED_KEY, []);
  const [cars, setCars] = useLocal<Record<string, number>>("fence.sent.cars", {});
  const [settlement, setSettlement] = useLocal("fence.sent.settlement", 0);
  const [plot, setPlot] = useLocal("fence.sent.plot", 0);

  useEffect(() => {
    fetch(dataUrl("shipments.json")).then((r) => r.json()).then(setD);
  }, []);

  const byId = useMemo(() => new Map(d?.nodes.map((n, i) => [n.id, { n, i }]) ?? []), [d]);
  const have = useMemo(() => new Set(unlocked), [unlocked]);

  if (!d) return <p className="muted pad">Loading shipments…</p>;

  const toggle = (id: string) => {
    const next = new Set(have);
    if (next.has(id)) {
      // lock it and everything that depends on it
      const drop = (x: string) => {
        next.delete(x);
        for (const n of d.nodes) if (next.has(n.id) && n.requires.includes(x)) drop(n.id);
      };
      drop(id);
    } else {
      const add = (x: string) => {
        next.add(x);
        for (const r of byId.get(x)?.n.requires ?? []) if (!next.has(r)) add(r);
      };
      add(id);
    }
    setUnlocked([...next]);
  };

  const shipSpent = d.nodes.filter((n) => have.has(n.id)).reduce((a, n) => a + n.cost, 0);
  const shipTotal = d.nodes.reduce((a, n) => a + n.cost, 0);
  const vehicles = { ...d.vehicles.cars, ...d.vehicles.helicopters };
  const vehSpent = Object.entries(cars).reduce((a, [id, n]) => a + (vehicles[id] ?? 0) * n * d.vehicles.share, 0);
  const sum = (a: number[], k: number) => a.slice(0, k).reduce((x, y) => x + y, 0);
  const propSpent = sum(d.vehicles.properties.settlement, settlement) + sum(d.vehicles.properties.plot, plot);
  const total = shipSpent + vehSpent + propSpent;
  const years = Math.min(MAX_YEARS, Math.floor(total / YEAR));

  const nodes = d.nodes.filter((n) => n.category === cat);
  const tiers = [...new Set(nodes.map((n) => n.tier))].sort((a, b) => a - b);
  const { size, columns } = d.atlas;

  return (
    <div className="sentence">
      <section className="panel rap">
        <div className="rap-card">
          <div className="mug">
            <span className="mug-h">ROB RUN COUNTY · BOOKING</span>
            <div className="mug-face">?</div>
            <div className="mug-board">THE FENCE · #{String(Math.round(total / 1000)).padStart(6, "0")}</div>
          </div>
          <div className="charges">
            <h1 className="title">Rap sheet</h1>
            <p className="sub">Tick what you've unlocked in your Shipments tree and what you own, or open Shipments in game while Scan is running to have unlocks ticked for you. Every {money(YEAR)} spent adds a year.</p>
            <div className="sentence-num">
              <span className="years">{years}</span>
              <span className="of">/ {MAX_YEARS} YEARS</span>
              {years >= MAX_YEARS && <span className="stamp">LIFE</span>}
            </div>
            <div className="meter warn">
              <i style={{ width: `${(years / MAX_YEARS) * 100}%` }} />
            </div>
            <dl className="ledger">
              <dt>Shipments unlocked</dt>
              <dd>
                {money(shipSpent)} <small>of {money(shipTotal)} · {have.size}/{d.nodes.length}</small>
              </dd>
              <dt>Vehicles ({Math.round(d.vehicles.share * 100)}% of price)</dt>
              <dd>{money(vehSpent)}</dd>
              <dt>Properties</dt>
              <dd>{money(propSpent)}</dd>
              <dt className="total">Total spent</dt>
              <dd className="total">{money(total)}</dd>
            </dl>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="cat-tabs">
          {d.categories.map((c) => {
            const all = d.nodes.filter((n) => n.category === c.id);
            const got = all.filter((n) => have.has(n.id)).length;
            return (
              <button key={c.id} className={cat === c.id ? "chip on" : "chip"} onClick={() => setCat(c.id)}>
                {c.label} <small>{got}/{all.length}</small>
              </button>
            );
          })}
          <button className="chip ghost" onClick={() => setUnlocked([])}>
            Clear all
          </button>
        </div>
        <div className="tree">
          {tiers.map((t) => (
            <div key={t} className="tree-tier">
              <span className="tier-label">Tier {t}</span>
              <div className="nodes">
                {nodes
                  .filter((n) => n.tier === t)
                  .map((n) => {
                    const idx = byId.get(n.id)!.i;
                    const on = have.has(n.id);
                    const ready = n.requires.every((r) => have.has(r));
                    return (
                      <button
                        key={n.id}
                        className={["node", on ? "on" : "", !on && !ready ? "far" : ""].join(" ")}
                        onClick={() => toggle(n.id)}
                        title={n.requires.length ? `Needs: ${n.requires.map((r) => byId.get(r)?.n.name).join(", ")}` : "No requirements"}
                      >
                        <span
                          className="node-ico"
                          style={{
                            backgroundImage: `url(${dataUrl(d.atlas.file)})`,
                            backgroundSize: `${columns * 48}px auto`,
                            backgroundPosition: `-${(idx % columns) * 48}px -${Math.floor(idx / columns) * 48}px`,
                          }}
                          data-size={size}
                        />
                        <span className="node-name">{n.name}</span>
                        <span className="node-cost">{money(n.cost)}</span>
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="panel owned">
        <h2 className="h2">Vehicles you own</h2>
        <div className="veh-grid">
          {Object.entries(vehicles).map(([id, price]) => (
            <div key={id} className="veh">
              <div>
                <strong>{pretty(id)}</strong>
                <small>{money(price)}</small>
              </div>
              <div className="stepper">
                <button onClick={() => setCars({ ...cars, [id]: Math.max(0, (cars[id] ?? 0) - 1) })} aria-label="One fewer">
                  −
                </button>
                <span>{cars[id] ?? 0}</span>
                <button onClick={() => setCars({ ...cars, [id]: (cars[id] ?? 0) + 1 })} aria-label="One more">
                  +
                </button>
              </div>
            </div>
          ))}
        </div>
        <h2 className="h2">Properties</h2>
        <div className="veh-grid">
          {(
            [
              ["Settlement", settlement, setSettlement, d.vehicles.properties.settlement],
              ["Plot", plot, setPlot, d.vehicles.properties.plot],
            ] as const
          ).map(([label, value, set, prices]) => (
            <div key={label} className="veh">
              <div>
                <strong>{label}</strong>
                <small>{value ? `Level ${value} · ${money(prices.slice(0, value).reduce((a, b) => a + b, 0))}` : "None"}</small>
              </div>
              <div className="seg">
                {[0, 1, 2, 3].map((l) => (
                  <button key={l} className={value === l ? "on" : ""} onClick={() => set(l)}>
                    {l || "–"}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="legend muted">
          Shipment costs from {d.source}. {d.vehicles.source}. {d.vehicles.properties.source}.
        </p>
      </section>
    </div>
  );
}
