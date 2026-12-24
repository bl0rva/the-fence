import { Fragment, useEffect, useMemo, useState } from "react";
import { Icon } from "../Icons";
import { iconUrl, money, type GameData, type KeyDetail, type KeyItem, type KeyTool } from "../data";
import type { Inventory } from "../inventory";
import type { CrewSync } from "../sync";
import { useLocal } from "../store";
import { usePhone } from "../usePhone";

type Show = "have" | "missing" | "all";
type Kind = "all" | "ID Card" | "Keycard" | "Room Key" | "Safe Key" | "Yacht Key";

export const RARITY_COLOR: Record<KeyItem["rarity"], string> = {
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
  const [open, setOpen] = useState<string | null>(null);
  const phone = usePhone();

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
  // phones show short rows, with the keys you can run first
  const have = list.filter((k) => inv.count(k.id) > 0);
  const missing = list.filter((k) => inv.count(k.id) === 0);
  const groups = phone
    ? [
        { title: `On hand (${have.reduce((a, k) => a + inv.count(k.id), 0)})`, note: `worth ${money(have.reduce((a, k) => a + inv.count(k.id) * k.value, 0))}`, keys: have },
        { title: "Don't have", note: `${missing.length} keys`, keys: missing },
      ].filter((g) => g.keys.length)
    : [{ title: "", note: "", keys: list }];
  const last = inv.runs[inv.runs.length - 1];
  const lastKey = last && data.keysById.get(last.id);

  const openKey = open ? data.keysById.get(open) : undefined;
  return (
    <div className={openKey ? "col-layout with-drawer" : "col-layout"}>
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

      {groups.map((g) => (
      <Fragment key={g.title}>
      {g.title && (
        <h2 className="phone-h">
          {g.title} <small>{g.note}</small>
        </h2>
      )}
      <div className="key-grid">
        {g.keys.map((k) => {
          const n = inv.count(k.id);
          const holders = crew.filter((m) => (m.items[k.id] ?? 0) > 0);
          return (
            <article
              key={k.id}
              className={`key-card${n > 0 ? " have" : ""}${open === k.id ? " sel" : ""}`}
              style={{ ["--rar" as string]: RARITY_COLOR[k.rarity] }}
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("button")) return;
                setOpen(open === k.id ? null : k.id);
              }}
            >
              <div className="key-top">
                <div className="key-icon">
                  <img src={iconUrl(k.id)} alt="" loading="lazy" />
                </div>
                <div className="key-info">
                  <span className="key-place">{k.place}</span>
                  <span className="key-kind">
                    <i>{k.rarity}</i> {k.name}
                    {phone && ` · ${money(k.value)}`}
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
      </Fragment>
      ))}
      <p className="hint">{phone ? "Tap" : "Click"} a key for where it's used and what to bring. Runnin' It takes the key off your count, since it gets used or lost on the run either way. NEW WIPE clears the run log. Key info from MetaForge.</p>
    </section>
    {openKey && <KeyDrawer k={openKey} info={data.keyDetails.get(openKey.id)} inv={inv} crew={crew} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function KeyDrawer({ k, info, inv, crew, onClose }: { k: KeyItem; info?: KeyDetail; inv: Inventory; crew: CrewSync["members"]; onClose: () => void }) {
  const n = inv.count(k.id);
  const runs = inv.runs.filter((r) => r.id === k.id);
  const holders = crew.filter((m) => (m.items[k.id] ?? 0) > 0);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return (
    <>
    <div className="backdrop" onClick={onClose} />
    <aside className="panel drawer key-drawer" aria-label={`${k.place} ${k.name}`} style={{ ["--rar" as string]: RARITY_COLOR[k.rarity] }}>
      <button className="x" onClick={onClose} aria-label="Close">
        <Icon name="close" />
      </button>
      <div className="drawer-head">
        <div className="big-slot key-big">
          <img src={iconUrl(k.id)} alt="" />
        </div>
        <div>
          <span className="key-rar">{k.rarity}</span>
          <h2>{k.place}</h2>
          <p className="muted">{k.name}</p>
          <button className="run-btn" disabled={n === 0} onClick={() => inv.runKey(k.id)}>
            Runnin' It
          </button>
        </div>
      </div>
      <dl className="facts">
        <dt>
          <Icon name="pin" size={16} /> Opens
        </dt>
        <dd>{k.desc}</dd>
        <dt>
          <Icon name="cash" size={16} /> Sell value
        </dt>
        <dd>{money(k.value)}</dd>
        <dt>
          <Icon name="key" size={16} /> Run this wipe
        </dt>
        <dd>{runs.length ? `${runs.length}×` : "Not yet"}</dd>
        {holders.length > 0 && (
          <>
            <dt>
              <Icon name="crew" size={16} /> Crew has it
            </dt>
            <dd>{holders.map((m) => `${m.name || "Unnamed"} ×${m.items[k.id]}`).join(", ")}</dd>
          </>
        )}
      </dl>

      <h3 className="drawer-h">
        <Icon name="pin" /> Where it's used
      </h3>
      {info?.building ? (
        <div className="key-where">
          <strong>{info.building.name}</strong>
          {info.room && <span className="muted"> · {info.room}</span>}
          {(info.building.cameras || info.building.alarmPanels) ? (
            <p className="muted">
              {[info.building.cameras ? `${info.building.cameras} camera${info.building.cameras > 1 ? "s" : ""}` : "", info.building.alarmPanels ? `${info.building.alarmPanels} alarm panel${info.building.alarmPanels > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ")}
            </p>
          ) : null}
          <div className="key-links">
            <button
              className="primary ghost small-btn"
              onClick={() => {
                localStorage.setItem("fence.map.focus", JSON.stringify(k.id));
                if (location.hash === "#map") window.dispatchEvent(new Event("fence-map-focus"));
                else location.hash = "map";
              }}
            >
              <Icon name="pin" size={16} /> Show on map
            </button>
            {info.building.heistUrl && (
              <a className="link-btn" href={info.building.heistUrl} target="_blank" rel="noreferrer">
                Heist guide
              </a>
            )}
          </div>
          {info.confidence === "medium" && <p className="hint">This spot was matched from the heist pages, so double-check it in game.</p>}
        </div>
      ) : (
        <p className="muted">{info?.opens === "sell" ? "Not used on the map. It's for selling." : `${k.place}. Not on MetaForge's map yet.`}</p>
      )}

      <h3 className="drawer-h">
        <Icon name="box" /> What to bring
      </h3>
      {info?.needs.length ? (
        <ToolList tools={info.needs} />
      ) : (
        <p className="muted">{info ? (info.opens === "sell" ? "Nothing, just sell it." : "Just the key.") : "Unknown yet."}</p>
      )}
      {info?.alsoUsefulHere.length ? (
        <>
          <p className="sub-h">Also useful here</p>
          <ToolList tools={info.alsoUsefulHere} />
        </>
      ) : null}
      {info?.note && <p className="hint">{info.note}</p>}

      {info?.howToGet && (
        <>
          <h3 className="drawer-h">
            <Icon name="search" /> How to get the key
          </h3>
          <p className="key-how">{info.howToGet}</p>
        </>
      )}

      <h3 className="drawer-h qty-h">
        <Icon name="layers" /> On hand
      </h3>
      <div className="stepper big">
        <button onClick={() => inv.set(k.id, Math.max(0, n - 1))} aria-label="One fewer">
          <Icon name="minus" />
        </button>
        <span>{n}</span>
        <button onClick={() => inv.set(k.id, n + 1)} aria-label="One more">
          <Icon name="plus" />
        </button>
      </div>
    </aside>
    </>
  );
}

function ToolList({ tools }: { tools: KeyTool[] }) {
  return (
    <ul className="where">
      {tools.map((t) => (
        <li key={t.id}>
          <div>
            <strong>
              {t.name}
              {t.count && t.count > 1 ? ` ×${t.count}` : ""}
            </strong>
            {t.note && <p>{t.note}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
