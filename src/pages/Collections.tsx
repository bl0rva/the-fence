import { useEffect, useMemo, useState } from "react";
import {
  TIERS,
  collectionName,
  iconUrl,
  money,
  normalize,
  progressOf,
  setNickname,
  type Collection,
  type GameData,
  type Tier,
} from "../data";
import type { Inventory } from "../inventory";
import { Icon } from "../Icons";
import { useLocal } from "../store";
import { PhoneSummary } from "../Phone";
import { usePhone } from "../usePhone";

type Status = "all" | "complete" | "progress" | "todo";
type Sort = "game" | "az" | "progress";

export const TIER_LABEL: Record<Tier, string> = { basic: "Basic", purple: "Purple", gold: "Gold" };

export default function CollectionsPage({ data, inv }: { data: GameData; inv: Inventory }) {
  const [query, setQuery] = useLocal("fence.col.query", "");
  const [tier, setTier] = useLocal<"all" | Tier>("fence.col.tier", "all");
  const [status, setStatus] = useLocal<Status>("fence.col.status", "all");
  const [sort, setSort] = useLocal<Sort>("fence.col.sort", "game");
  const phone = usePhone();
  const [deskView, setDeskView] = useLocal<"grid" | "list">("fence.col.view", "grid");
  const [phoneView, setPhoneView] = useLocal<"grid" | "list">("fence.col.phoneView", "list");
  const [view, setView] = phone ? [phoneView, setPhoneView] : [deskView, setDeskView];
  const [finding, setFinding] = useState(() => !!query || status !== "all" || sort !== "game");
  const [selected, setSelected] = useState<{ item: string; set: number } | null>(null);
  const { collections } = data.catalog;
  const q = normalize(query.trim());

  const visible = (c: Collection) => {
    const p = progressOf(c, inv.count);
    if (tier !== "all" && c.tier !== tier) return false;
    if (status === "complete" && !p.complete) return false;
    if (status === "progress" && (p.complete || p.ratio === 0)) return false;
    if (status === "todo" && p.complete) return false;
    if (!q) return true;
    if (normalize(collectionName(c.id) + " " + setNickname(c.id)).includes(q)) return true;
    return c.items.some((i) => normalize(data.itemsById.get(i.id)?.name ?? "").includes(q));
  };
  const sorter = (a: Collection, b: Collection) =>
    sort === "az"
      ? setNickname(a.id).localeCompare(setNickname(b.id))
      : sort === "progress"
        ? progressOf(b, inv.count).ratio - progressOf(a, inv.count).ratio
        : a.id - b.id;

  return (
    <div className={selected ? "col-layout with-drawer" : "col-layout"}>
      <section className="panel col-main">
        <div className="col-head">
          <div>
            <h1 className="title">Collections</h1>
            <p className="sub">Track every collection set, its items, and pack it out for cash.</p>
          </div>
          {phone && (
            <button className={finding ? "find-btn on" : "find-btn"} aria-expanded={finding} aria-label="Search and sort" onClick={() => setFinding(!finding)}>
              <Icon name="search" size={22} />
            </button>
          )}
          <div className="filters" hidden={phone && !finding}>
            <label className="search">
              <Icon name="search" />
              <input type="search" placeholder="Search sets or items…" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            {!phone && <select value={tier} onChange={(e) => setTier(e.target.value as "all" | Tier)} aria-label="Tier">
              <option value="all">All tiers</option>
              <option value="basic">Basic</option>
              <option value="purple">Purple</option>
              <option value="gold">Gold</option>
            </select>}
            <select value={status} onChange={(e) => setStatus(e.target.value as Status)} aria-label="Status">
              <option value="all">All statuses</option>
              <option value="progress">In progress</option>
              <option value="todo">Not complete</option>
              <option value="complete">Ready to pack</option>
            </select>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
              <option value="game">Game order</option>
              <option value="az">A–Z</option>
              <option value="progress">Most complete</option>
            </select>
            <div className="seg">
              <button className={view === "grid" ? "on" : ""} onClick={() => setView("grid")} aria-label="Grid view">
                ▦
              </button>
              <button className={view === "list" ? "on" : ""} onClick={() => setView("list")} aria-label="List view">
                ☰
              </button>
            </div>
          </div>
        </div>

        {phone && (
          <>
            <PhoneSummary data={data} inv={inv} />
            <div className="tier-chips">
              <button className={tier === "all" ? "chip on" : "chip"} onClick={() => setTier("all")}>
                All
              </button>
              {TIERS.map((t) => {
                const all = collections.filter((c) => c.tier === t.tier);
                return (
                  <button key={t.tier} className={tier === t.tier ? "chip on" : "chip"} onClick={() => setTier(t.tier)}>
                    <i className={`sq ${t.tier}`} /> {TIER_LABEL[t.tier]}{" "}
                    <small>
                      {all.filter((c) => progressOf(c, inv.count).complete).length}/{all.length}
                    </small>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {TIERS.map((t) => {
          const all = collections.filter((c) => c.tier === t.tier);
          const list = all.filter(visible).sort(sorter);
          if (!list.length) return null;
          const done = all.filter((c) => progressOf(c, inv.count).complete).length;
          return (
            <section key={t.tier} className={`tier-block ${t.tier}`}>
              <div className="tier-banner">
                <Icon name="box" size={26} />
                <h2>{t.title}</h2>
                <span className="price">{money(t.reward)}</span>
                <span className="count">({all.length} sets)</span>
                <div className="tier-prog">
                  <span>
                    {done} / {all.length} ready ({Math.round((done / all.length) * 100)}%)
                  </span>
                  <div className="meter">
                    <i style={{ width: `${(done / all.length) * 100}%` }} />
                  </div>
                </div>
              </div>
              <div className={view === "grid" ? "set-grid" : "set-list"}>
                {list.map((c) => (
                  <SetCard key={c.id} c={c} data={data} inv={inv} query={q} selected={selected} onSelect={setSelected} />
                ))}
              </div>
            </section>
          );
        })}
      </section>
      {selected && <ItemDrawer data={data} inv={inv} itemId={selected.item} setId={selected.set} onClose={() => setSelected(null)} />}
    </div>
  );
}

function SetCard({
  c,
  data,
  inv,
  query,
  selected,
  onSelect,
}: {
  c: Collection;
  data: GameData;
  inv: Inventory;
  query: string;
  selected: { item: string; set: number } | null;
  onSelect: (s: { item: string; set: number }) => void;
}) {
  const p = progressOf(c, inv.count);
  const packedN = inv.packed.filter((x) => x === c.id).length;
  const got = c.items.filter((i) => inv.count(i.id) >= i.quantity).length;
  const reward = TIERS.find((t) => t.tier === c.tier)!.reward;
  return (
    <article className={`set-card tier-${c.tier}${p.complete ? " complete" : ""}`}>
      <div className="set-title">
        <h3>{setNickname(c.id)}</h3>
        <span className="set-badges">
          {packedN > 0 && (
            <span className="packed-badge" title={`Packed ${packedN}× since your last sale`}>
              <Icon name="box" size={12} /> ×{packedN}
            </span>
          )}
          <span className={`badge ${c.tier}`}>{collectionName(c.id)}</span>
        </span>
      </div>
      <div className="slots">
        {c.items.map((ri) => {
          const item = data.itemsById.get(ri.id);
          const n = inv.count(ri.id);
          const done = n >= ri.quantity;
          const hit = query && normalize(item?.name ?? "").includes(query);
          const isSel = selected?.item === ri.id && selected.set === c.id;
          return (
            <button
              key={ri.id}
              className={["slot", c.tier, done ? "have" : n > 0 ? "part" : "", hit ? "hit" : "", isSel ? "sel" : ""].join(" ")}
              title={`${item?.name}${done ? " (found)" : ""}. Click for details, double-click to toggle found.`}
              onClick={() => onSelect({ item: ri.id, set: c.id })}
              onDoubleClick={() => inv.set(ri.id, done ? 0 : ri.quantity)}
            >
              <img src={iconUrl(ri.id)} alt={item?.name ?? ""} loading="lazy" />
              {ri.quantity > 1 && (
                <small className="qty">
                  {Math.min(n, ri.quantity)}/{ri.quantity}
                </small>
              )}
              {done && <span className="tick">✓</span>}
            </button>
          );
        })}
      </div>
      {p.complete ? (
        <button className="pack-btn" onClick={() => inv.pack(c.id, c.items)} title={`Pack this set into cargo (${money(reward)}): takes the items it uses out of your tracker`}>
          <Icon name="box" size={16} /> MARK AS PACKED
        </button>
      ) : (
        <div className="set-prog">
          <div className="meter">
            <i style={{ width: `${p.ratio * 100}%` }} />
          </div>
          <span>
            {got} / {c.items.length}
          </span>
        </div>
      )}
    </article>
  );
}

function ItemDrawer({
  data,
  inv,
  itemId,
  setId,
  onClose,
}: {
  data: GameData;
  inv: Inventory;
  itemId: string;
  setId: number;
  onClose: () => void;
}) {
  const item = data.itemsById.get(itemId)!;
  const set = data.catalog.collections[setId];
  const need = set.items.find((i) => i.id === itemId)?.quantity ?? 1;
  const n = inv.count(itemId);
  const found = n >= need;
  const origins = data.origins[itemId] ?? [];
  const reward = TIERS.find((t) => t.tier === set.tier)!.reward;
  const usedIn = useMemo(() => item.collections.map((id) => setNickname(id)).join(", "), [item]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
    <div className="backdrop" onClick={onClose} />
    <aside className="panel drawer" aria-label={item.name}>
      <button className="x" onClick={onClose} aria-label="Close">
        <Icon name="close" />
      </button>
      <div className="drawer-head">
        <div className={`big-slot ${item.tier}`}>
          <img src={iconUrl(itemId)} alt="" />
        </div>
        <div>
          <span className={`badge ${item.tier}`}>{TIER_LABEL[item.tier]}</span>
          <h2>{item.name}</h2>
          <p className="muted">Collection: {setNickname(setId)}</p>
          <button className={found ? "found on" : "found"} onClick={() => inv.set(itemId, found ? 0 : need)}>
            <Icon name="check" /> {found ? "FOUND" : "MARK AS FOUND"}
          </button>
        </div>
      </div>
      <dl className="facts">
        <dt>
          <Icon name="tag" size={16} /> Rarity
        </dt>
        <dd className={`t-${item.tier}`}>{TIER_LABEL[item.tier]}</dd>
        <dt>
          <Icon name="layers" size={16} /> Set
        </dt>
        <dd>
          {setNickname(setId)} ({collectionName(setId)})
        </dd>
        <dt>
          <Icon name="cash" size={16} /> Packout value
        </dt>
        <dd>{money(reward)} (set)</dd>
        {item.collections.length > 1 && (
          <>
            <dt>
              <Icon name="box" size={16} /> Used in
            </dt>
            <dd>{usedIn}</dd>
          </>
        )}
        <dt>
          <Icon name="box" size={16} /> Needed
        </dt>
        <dd>{need > 1 ? `x${need} (bulk item)` : "x1"}</dd>
      </dl>
      <h3 className="drawer-h">
        <Icon name="pin" /> Where to get it
      </h3>
      {origins.length === 0 && <p className="muted">Unknown in the community data.</p>}
      <ul className="where">
        {origins.map((o, i) => (
          <li key={i}>
            <span className={o.guaranteed ? "dot g" : "dot c"} title={o.guaranteed ? "Guaranteed" : "Random"} />
            <div>
              <strong>{o.label}</strong>
              {o.places && <p>{o.places}</p>}
            </div>
          </li>
        ))}
      </ul>
      <h3 className="drawer-h qty-h">
        <Icon name="layers" /> {need > 1 ? `Bulk quantity (x${need})` : "Quantity"}
      </h3>
      <div className="stepper big">
        <button onClick={() => inv.set(itemId, Math.max(0, n - 1))} aria-label="One fewer">
          <Icon name="minus" />
        </button>
        <span>{n}</span>
        <button onClick={() => inv.set(itemId, n + 1)} aria-label="One more">
          <Icon name="plus" />
        </button>
        <button className="max" onClick={() => inv.set(itemId, need)}>
          {need > 1 ? "MAX" : "SET 1"}
        </button>
      </div>
      <p className="legend muted">● guaranteed &nbsp; ○ random · community data from {data.catalog.date}</p>
    </aside>
    </>
  );
}
