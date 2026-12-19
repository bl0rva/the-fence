import { useState } from "react";
import { Icon } from "../Icons";
import { countdown, useLocal, useNow } from "../store";

interface Offer {
  id: string;
  name: string;
  kind: "Item" | "Pack" | "Bundle";
  price: string;
  rarity: "basic" | "purple" | "gold";
  badge: "" | "NEW" | "LEAVING SOON";
  contents: string;
}
interface Week {
  start: number;
  offers: Offer[];
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function nextReset(day: number, hour: number, now: number) {
  const d = new Date(now);
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour);
  let add = (day - d.getDay() + 7) % 7;
  if (add === 0 && t.getTime() <= now) add = 7;
  t.setDate(t.getDate() + add);
  return t.getTime();
}

const blank: Omit<Offer, "id"> = { name: "", kind: "Item", price: "", rarity: "basic", badge: "", contents: "" };

export default function ShopPage() {
  const now = useNow(1000);
  const [reset, setReset] = useLocal("fence.shop.reset", { day: 4, hour: 12 });
  const [week, setWeek] = useLocal<Week>("fence.shop.week", { start: Date.now(), offers: [] });
  const [history, setHistory] = useLocal<Week[]>("fence.shop.history", []);
  const [form, setForm] = useState(blank);
  const [open, setOpen] = useState(false);
  const next = nextReset(reset.day, reset.hour, now);

  const add = () => {
    if (!form.name.trim()) return;
    setWeek({ ...week, offers: [...week.offers, { ...form, name: form.name.trim(), id: crypto.randomUUID() }] });
    setForm(blank);
  };
  const newWeek = () => {
    if (week.offers.length) setHistory([week, ...history].slice(0, 26));
    setWeek({ start: Date.now(), offers: [] });
  };

  return (
    <div className="shop">
      <section className="panel shop-head">
        <div>
          <h1 className="title">Shop</h1>
          <p className="sub">This week's shop rotation: items, packs and bundles. Kefir doesn't publish the rotation anywhere we can read, so the crew logs it here.</p>
        </div>
        <div className="reset">
          <small>Resets in</small>
          <strong>{countdown(next - now)}</strong>
          <span className="muted">
            <select value={reset.day} onChange={(e) => setReset({ ...reset, day: +e.target.value })} aria-label="Reset day">
              {DAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
            <select value={reset.hour} onChange={(e) => setReset({ ...reset, hour: +e.target.value })} aria-label="Reset hour">
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {new Date(2026, 0, 1, h).toLocaleTimeString(undefined, { hour: "numeric" })}
                </option>
              ))}
            </select>
          </span>
        </div>
      </section>

      <section className="panel">
        <div className="col-head">
          <h2 className="h2">This week</h2>
          <div className="chips">
            <button className="primary" onClick={() => setOpen(!open)}>
              <Icon name="plus" /> Add an offer
            </button>
            <button className="chip" onClick={newWeek}>
              Start a new week
            </button>
          </div>
        </div>
        {open && (
          <div className="offer-form">
            <input placeholder="Name, e.g. Desert Viper AK skin" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Offer["kind"] })} aria-label="Type">
              <option>Item</option>
              <option>Pack</option>
              <option>Bundle</option>
            </select>
            <input placeholder="Price, e.g. 1,200 B-Coins" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
            <select value={form.rarity} onChange={(e) => setForm({ ...form, rarity: e.target.value as Offer["rarity"] })} aria-label="Rarity">
              <option value="basic">Basic</option>
              <option value="purple">Purple</option>
              <option value="gold">Gold</option>
            </select>
            <select value={form.badge} onChange={(e) => setForm({ ...form, badge: e.target.value as Offer["badge"] })} aria-label="Badge">
              <option value="">No badge</option>
              <option>NEW</option>
              <option>LEAVING SOON</option>
            </select>
            <input placeholder="What's inside (packs and bundles)" value={form.contents} onChange={(e) => setForm({ ...form, contents: e.target.value })} />
            <button className="primary" onClick={add}>
              Add
            </button>
          </div>
        )}
        {week.offers.length === 0 && <p className="muted">Nothing logged for this week yet. Open the in-game shop and add what's on sale.</p>}
        <div className="offers">
          {week.offers.map((o) => (
            <article key={o.id} className={`offer ${o.rarity}`}>
              {o.badge && <span className={o.badge === "NEW" ? "obadge new" : "obadge leaving"}>{o.badge}</span>}
              <small>{o.kind}</small>
              <h3>{o.name}</h3>
              {o.contents && <p>{o.contents}</p>}
              <strong>{o.price}</strong>
              <button className="mini" onClick={() => setWeek({ ...week, offers: week.offers.filter((x) => x.id !== o.id) })} aria-label={`Remove ${o.name}`}>
                <Icon name="trash" size={14} />
              </button>
            </article>
          ))}
        </div>
      </section>

      {history.length > 0 && (
        <section className="panel">
          <h2 className="h2">Past weeks</h2>
          <div className="past">
            {history.map((w) => (
              <div key={w.start} className="past-week">
                <strong>Week of {new Date(w.start).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</strong>
                <span className="muted">{w.offers.map((o) => o.name).join(" · ")}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <p className="legend muted pad">
        For packs and skins, MetaForge keeps a{" "}
        <a href="https://metaforge.app/rob-run/skins" target="_blank" rel="noreferrer">
          skins and packs list
        </a>
        .
      </p>
    </div>
  );
}
