import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dataUrl, iconUrl, type GameData, type KeyDetail, type KeyItem } from "../data";
import type { Inventory } from "../inventory";
import type { CrewSync, MapPin } from "../sync";
import { Icon } from "../Icons";
import { KeyDrawer, RARITY_COLOR } from "./Keys";
import { useLocal } from "../store";
import { usePhone } from "../usePhone";

// Building spots come in MetaForge's Looty Bay map units. Buildings someone has placed by hand
// ("anchors", from data/maps/looty-bay.json plus your own fixes) sit exactly where placed, and
// every other building is lined up from them with a best-fit stretch, shift and turn.
type UV = { u: number; v: number };
type Fit = [number, number, number, number, number, number]; // u = a·x + b·y + c, v = d·x + e·y + f
const GUESS: Fit = [0.4 / 512, 0, 287 / 512, 0, -0.38 / 512, 322 / 512];

function solve3(m: number[][], r: number[]): number[] | null {
  // Cramer's rule for the 3×3 normal equations
  const det = (a: number[][]) =>
    a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const d = det(m);
  if (Math.abs(d) < 1e-9) return null;
  return [0, 1, 2].map((c) => det(m.map((row, i) => row.map((v, j) => (j === c ? r[i] : v)))) / d);
}

/** Best-fit map from MetaForge units to the image, from 3 or more placed buildings. */
function fitFrom(points: { x: number; y: number; u: number; v: number }[]): Fit | null {
  if (points.length < 3) return null;
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], ru = [0, 0, 0], rv = [0, 0, 0];
  for (const p of points) {
    const row = [p.x, p.y, 1];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) m[i][j] += row[i] * row[j];
      ru[i] += row[i] * p.u;
      rv[i] += row[i] * p.v;
    }
  }
  const a = solve3(m, ru), b = solve3(m, rv);
  return a && b ? [a[0], a[1], a[2], b[0], b[1], b[2]] : null;
}
const apply = (f: Fit, x: number, y: number): UV => ({ u: f[0] * x + f[1] * y + f[2], v: f[3] * x + f[4] * y + f[5] });

interface MapInfo { image: string; aspect?: number; anchors: Record<string, UV> }

const MIN_Z = 1;

interface Building {
  name: string;
  u: number;
  v: number;
  keys: { key: KeyItem; info: KeyDetail }[];
}

export default function MapPage({
  data,
  inv,
  sync,
  myPins,
  setMyPins,
  myName,
}: {
  data: GameData;
  inv: Inventory;
  sync: CrewSync;
  myPins: Record<string, MapPin>;
  setMyPins: (v: Record<string, MapPin> | ((o: Record<string, MapPin>) => Record<string, MapPin>)) => void;
  myName: string;
}) {
  const [info, setInfo] = useState<MapInfo>({ image: "looty-bay-game.webp", aspect: 1.3699, anchors: {} });
  useEffect(() => {
    fetch(dataUrl("maps/looty-bay.json"))
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setInfo(j))
      .catch(() => {});
  }, []);
  const [myFixes, setMyFixes] = useLocal<Record<string, UV>>("fence.map.anchors.v3", {});
  const [fixing, setFixing] = useState(false);
  const [dragPin, setDragPin] = useState<{ name: string; u: number; v: number } | null>(null);

  const buildings = useMemo(() => {
    const by = new Map<string, Building & { x: number; y: number; placed: boolean }>();
    for (const d of data.keyDetails.values()) {
      const key = data.keysById.get(d.id);
      const b = d.building;
      if (!key || !b || typeof b.x !== "number") continue;
      let e = by.get(b.name);
      if (!e) {
        e = { name: b.name, x: b.x, y: b.y, u: 0, v: 0, placed: false, keys: [] };
        by.set(b.name, e);
      }
      e.keys.push({ key, info: d });
    }
    const anchors = { ...info.anchors, ...myFixes };
    const list = [...by.values()];
    const fit = fitFrom(list.filter((b) => anchors[b.name]).map((b) => ({ x: b.x, y: b.y, ...anchors[b.name] }))) ?? GUESS;
    for (const b of list) {
      const a = anchors[b.name];
      Object.assign(b, a ?? apply(fit, b.x, b.y), { placed: !!a });
    }
    return list;
  }, [data, info, myFixes]);

  const crew = sync.crewId ? sync.members : [];
  const [sel, setSel] = useState<{ building: string; key: string } | null>(null);
  const [z, setZ] = useState(1);
  const [t, setT] = useState({ x: 0, y: 0 });
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);
  // Fingers on the map, and where a two-finger zoom started.
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; mx: number; my: number; z: number; tx: number; ty: number } | null>(null);
  const swiped = useRef(false);

  const phone = usePhone();
  const aspect = info.aspect ?? 1;
  const maxZ = phone ? 10 : 5; // the map starts out much smaller on a phone
  const [toolsOpen, setToolsOpen] = useState(false);
  const [details, setDetails] = useState(false);

  const size = () => boxRef.current?.getBoundingClientRect() ?? { width: 1, height: 1, left: 0, top: 0 };
  // The map's own size at zoom 1. On a phone the frame fills the screen, so it's taller than the map.
  const mapSize = useCallback(() => {
    const { width, height } = size();
    return { mw: width, mh: phone ? width / aspect : height };
  }, [phone, aspect]);
  const clamp = useCallback((nz: number, x: number, y: number) => {
    const { width, height } = size();
    const { mw, mh } = mapSize();
    // keep the map covering the frame, or centred when it's smaller than the frame
    const fit = (room: number, v: number) => (room > 0 ? room / 2 : Math.min(0, Math.max(room, v)));
    return { x: fit(width - mw * nz, x), y: fit(height - mh * nz, y) };
  }, [mapSize]);
  const zoomAt = useCallback(
    (nz: number, cx: number, cy: number) => {
      nz = Math.min(maxZ, Math.max(MIN_Z, nz));
      setZ((oz) => {
        setT((ot) => clamp(nz, cx - ((cx - ot.x) * nz) / oz, cy - ((cy - ot.y) * nz) / oz));
        return nz;
      });
    },
    [clamp, maxZ],
  );
  const centerOn = useCallback(
    (u: number, v: number, nz: number, at = 0.5) => {
      const { width, height } = size();
      const { mw, mh } = mapSize();
      setZ(nz);
      setT(clamp(nz, width / 2 - u * mw * nz, height * at - v * mh * nz));
    },
    [clamp, mapSize],
  );
  // On a phone, start zoomed in enough to fill the screen, and again after turning it.
  const fill = useCallback(() => centerOn(0.5, 0.5, Math.max(1, size().height / mapSize().mh)), [centerOn, mapSize]);
  useEffect(() => {
    if (!phone) {
      setZ(1);
      setT({ x: 0, y: 0 });
      return;
    }
    fill();
    let width = size().width;
    const onResize = () => {
      if (size().width === width) return;
      width = size().width;
      fill();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [phone, fill]);

  // a key's "Show on map" lands here
  const focus = useCallback(() => {
    const raw = localStorage.getItem("fence.map.focus");
    if (!raw) return;
    localStorage.removeItem("fence.map.focus");
    const id = JSON.parse(raw) as string;
    const b = buildings.find((x) => x.keys.some((k) => k.key.id === id));
    if (!b) return;
    setSel({ building: b.name, key: id });
    setDetails(false);
    // pins sit higher on a phone, clear of the key card at the bottom
    requestAnimationFrame(() => (phone ? centerOn(b.u, b.v, 5, 0.35) : centerOn(b.u, b.v, 3)));
  }, [buildings, centerOn, phone]);
  useEffect(() => {
    focus();
    window.addEventListener("fence-map-focus", focus);
    return () => window.removeEventListener("fence-map-focus", focus);
  }, [focus]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setZ((oz) => {
        const nz = Math.min(maxZ, Math.max(MIN_Z, oz * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
        const cx = e.clientX - r.left, cy = e.clientY - r.top;
        setT((ot) => clamp(nz, cx - ((cx - ot.x) * nz) / oz, cy - ((cy - ot.y) * nz) / oz));
        return nz;
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [clamp, maxZ]);

  const startPinch = () => {
    const [a, b] = [...fingers.current.values()];
    const r = size();
    pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top, z, tx: t.x, ty: t.y };
  };
  const onDown = (e: React.PointerEvent) => {
    const el = e.target as HTMLElement;
    const touch = e.pointerType === "touch";
    // a finger may land on a pin and still drag or zoom the map; a mouse has to grab the map itself
    if (el.closest(touch ? ".map-zoom" : "button")) return;
    if (touch) {
      if (e.isPrimary) {
        fingers.current.clear();
        pinch.current = null;
        swiped.current = false;
      }
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.current.size === 2) {
        startPinch();
        swiped.current = true;
        drag.current = null;
      }
      if (fingers.current.size > 1) return;
    }
    drag.current = { x: e.clientX, y: e.clientY, tx: t.x, ty: t.y, moved: false };
    if (!touch) {
      swiped.current = false;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
  };
  const onMove = (e: React.PointerEvent) => {
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinch.current;
    if (p) {
      const [a, b] = [...fingers.current.values()];
      const r = size();
      const nz = Math.min(maxZ, Math.max(MIN_Z, (p.z * Math.hypot(a.x - b.x, a.y - b.y)) / p.dist));
      const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
      setZ(nz);
      setT(clamp(nz, mx - ((p.mx - p.tx) * nz) / p.z, my - ((p.my - p.ty) * nz) / p.z));
      return;
    }
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    const touch = e.pointerType === "touch";
    if (Math.abs(dx) + Math.abs(dy) > (touch ? 8 : 4)) {
      d.moved = true;
      if (touch) swiped.current = true;
    }
    if (d.moved) setT(clamp(z, d.tx + dx, d.ty + dy));
  };
  /** A finger lifted. True if it was part of a two-finger zoom. */
  const liftFinger = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId);
    if (!pinch.current) return false;
    if (fingers.current.size >= 2) startPinch();
    else {
      pinch.current = null;
      // the finger still down carries on dragging
      const rest = [...fingers.current.values()][0];
      drag.current = rest ? { x: rest.x, y: rest.y, tx: t.x, ty: t.y, moved: true } : null;
    }
    return true;
  };
  const toUV = (cx: number, cy: number) => {
    const r = size();
    const { mw, mh } = mapSize();
    return { u: (cx - r.left - t.x) / (mw * z), v: (cy - r.top - t.y) / (mh * z) };
  };
  useEffect(() => {
    if (!dragPin) return;
    const move = (e: PointerEvent) => setDragPin((d) => (d ? { ...d, ...toUV(e.clientX, e.clientY) } : d));
    const up = (e: PointerEvent) => {
      const p = toUV(e.clientX, e.clientY);
      const clampUV = (n: number) => +Math.min(1, Math.max(0, n)).toFixed(4);
      setMyFixes((f) => ({ ...f, [dragPin.name]: { u: clampUV(p.u), v: clampUV(p.v) } }));
      setDragPin(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragPin?.name]);
  const [copied, setCopied] = useState(false);
  const copyFixes = async () => {
    const all = { ...info.anchors, ...myFixes };
    await navigator.clipboard.writeText(JSON.stringify({ image: info.image, anchors: all }));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const onUp = (e: React.PointerEvent) => {
    if (liftFinger(e)) return;
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || !adding) return;
    // add a pin where you clicked
    const { u, v } = toUV(e.clientX, e.clientY);
    if (u < 0 || v < 0 || u > 1 || v > 1) return;
    const id = `p${Date.now().toString(36)}`;
    setMyPins((p) => ({ ...p, [id]: { x: +u.toFixed(4), y: +v.toFixed(4), label: (label.trim() || "Pin").slice(0, 40), at: Date.now() } }));
    setLabel("");
    setAdding(false);
  };

  const selB = sel && buildings.find((b) => b.name === sel.building);
  const selK = selB?.keys.find((k) => k.key.id === sel?.key) ?? selB?.keys[0];
  const shown = onlyMine ? buildings.filter((b) => b.keys.some((k) => inv.count(k.key.id) > 0)) : buildings;
  const crewPins = crew.flatMap((m) => Object.entries(m.pins ?? {}).map(([id, p]) => ({ id: m.uid + id, p, who: m.name })));
  const pinScale = 1;

  return (
    <div className={selK ? "col-layout with-drawer" : "col-layout"}>
      <section className="panel map-page">
        <div className="col-head">
          <div>
            <h1 className="title">Looty Bay</h1>
            <p className="sub">Every building a key opens. Click a pin for the key, scroll or use + − to zoom, drag to move.</p>
          </div>
          <div className="filters">
            <div className="seg">
              <button className={!onlyMine ? "on" : ""} onClick={() => setOnlyMine(false)}>All keys</button>
              <button className={onlyMine ? "on" : ""} onClick={() => setOnlyMine(true)}>Keys I have</button>
            </div>
            {phone && (
              <button
                className={toolsOpen ? "find-btn on" : "find-btn"}
                aria-expanded={toolsOpen}
                aria-label="My pins"
                onClick={() => {
                  setToolsOpen(!toolsOpen);
                  setSel(null);
                }}
              >
                <Icon name="pin" size={22} />
              </button>
            )}
          </div>
        </div>

        <div className="map-frame">
          <div
            ref={boxRef}
            className={adding ? "map-box adding" : "map-box"}
            style={phone ? undefined : { aspectRatio: String(aspect) }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={(e) => {
              if (!liftFinger(e)) drag.current = null;
            }}
          >
            <div className="map-inner" style={{ transform: `translate(${t.x}px, ${t.y}px) scale(${z})`, ...(phone && { bottom: "auto", aspectRatio: String(aspect) }) }}>
              <img src={dataUrl(`maps/${info.image}`)} alt="Looty Bay map" draggable={false} />
              {shown.map((b) => {
                const have = b.keys.some((k) => inv.count(k.key.id) > 0);
                const on = selB?.name === b.name;
                const pos = dragPin?.name === b.name ? dragPin : b;
                return (
                  <button
                    key={b.name}
                    className={`map-pin${have ? " have" : ""}${on ? " on" : ""}${fixing && b.placed ? " placed" : ""}${fixing ? " fixing" : ""}`}
                    style={{ left: `${pos.u * 100}%`, top: `${pos.v * 100}%`, transform: `translate(-50%, -100%) scale(${pinScale / z})` }}
                    onPointerDown={(e) => {
                      if (!fixing) return;
                      e.stopPropagation();
                      setDragPin({ name: b.name, u: b.u, v: b.v });
                    }}
                    onClick={() => {
                      // on a phone, the end of a swipe or a pin drop isn't a tap on this building
                      if (fixing || (phone && (adding || swiped.current))) return;
                      setToolsOpen(false);
                      setSel(on ? null : { building: b.name, key: b.keys[0].key.id });
                    }}
                    title={`${b.name}: ${b.keys.length} key${b.keys.length > 1 ? "s" : ""}`}
                  >
                    <Icon name="key" size={16} />
                    {b.keys.length > 1 && <i>{b.keys.length}</i>}
                    {(z >= (phone ? 6 : 2.5) || on || fixing) && <span className="map-label">{b.name}</span>}
                  </button>
                );
              })}
              {[...Object.entries(myPins).map(([id, p]) => ({ id, p, who: "" })), ...crewPins].map(({ id, p, who }) => (
                <div
                  key={id}
                  className={who ? "map-note crew" : "map-note"}
                  style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, transform: `translate(-50%, -100%) scale(${pinScale / z})` }}
                >
                  <span className="map-dot" />
                  <span className="map-label">
                    {p.label}
                    {who && <small> · {who}</small>}
                  </span>
                </div>
              ))}
            </div>
            <div className="map-zoom">
              <button onClick={() => zoomAt(z * 1.5, size().width / 2, size().height / 2)} aria-label="Zoom in">
                <Icon name="plus" />
              </button>
              <button onClick={() => zoomAt(z / 1.5, size().width / 2, size().height / 2)} aria-label="Zoom out">
                <Icon name="minus" />
              </button>
              <button onClick={() => centerOn(0.5, 0.5, 1)} aria-label="Show the whole map">
                <Icon name="refresh" />
              </button>
            </div>
          </div>
        </div>

        {phone && (adding || fixing) && (
          <div className="map-toast">
            <span>{adding ? "Tap the map to drop your pin" : "Drag 3 or 4 buildings onto their real spot"}</span>
            <button
              className="primary"
              onClick={() => {
                setAdding(false);
                setFixing(false);
              }}
            >
              {adding ? "Cancel" : "Done"}
            </button>
          </div>
        )}
        <div className="map-more" hidden={phone && !toolsOpen}>
        <div className="map-tools">
          <input className="map-input" placeholder="Pin label, e.g. Car parked here" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} />
          <button className={adding ? "primary" : "primary ghost"} onClick={() => {
              setAdding((a) => !a);
              if (phone) setFixing(false);
              setToolsOpen(false);
            }}>
            {adding ? "Click the map to drop it…" : "Add a pin"}
          </button>
        </div>
        <div className="map-fix">
          <button className={fixing ? "primary" : "primary ghost"} onClick={() => {
              setFixing((f) => !f);
              if (phone) setAdding(false);
              setToolsOpen(false);
            }}>
            {fixing ? "Done fixing pins" : "Fix pins"}
          </button>
          {fixing && (
            <>
              <span className="muted">
                Drag 3 or 4 buildings you know (spread out, one per island is best) onto their real spot. The others line up from them. Placed: {Object.keys(myFixes).length}
              </span>
              <button className="link-btn" onClick={copyFixes}>{copied ? "Copied ✓" : "Copy positions"}</button>
              {Object.keys(myFixes).length > 0 && (
                <button className="link-btn" onClick={() => setMyFixes({})}>
                  Undo my fixes
                </button>
              )}
            </>
          )}
        </div>
        {Object.keys(myPins).length > 0 && (
          <ul className="map-mine">
            {Object.entries(myPins).map(([id, p]) => (
              <li key={id}>
                <span className="map-dot" />
                <button className="link-btn" onClick={() => {
                  setToolsOpen(false);
                  centerOn(p.x, p.y, phone ? 5 : 3);
                }}>{p.label}</button>
                <button
                  className="link-btn"
                  onClick={() =>
                    setMyPins((all) => {
                      const next = { ...all };
                      delete next[id];
                      return next;
                    })
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="hint">
          {sync.crewId
            ? `Your pins are shared with your crew${myName ? "" : " (set your name so they know they're yours)"}, and theirs show here in blue.`
            : "Your pins stay on this device. Join a crew on the Crew tab to share them."}{" "}
          Building spots are lined up by hand, so a pin can sit a little off the exact door.
        </p>
        </div>
      </section>

      {selB && selK && (
        <div className="map-side">
          {selB.keys.length > 1 && (
            <div className="panel map-keys">
              <strong>{selB.name}</strong>
              <div className="map-key-chips">
                {selB.keys.map(({ key, info }) => (
                  <button key={key.id} className={key.id === selK.key.id ? "chip on" : "chip"} onClick={() => setSel({ building: selB.name, key: key.id })}>
                    <img src={iconUrl(key.id)} alt="" />
                    {info.room ?? key.name}
                    {inv.count(key.id) > 0 && <b> ×{inv.count(key.id)}</b>}
                  </button>
                ))}
              </div>
            </div>
          )}
          {phone && !details ? (
            <div className="key-peek" style={{ ["--rar" as string]: RARITY_COLOR[selK.key.rarity] }}>
              <div className="rowx">
                <div className="key-icon">
                  <img src={iconUrl(selK.key.id)} alt="" />
                </div>
                <div className="key-info">
                  <span className="key-kind">
                    <i>{selK.key.rarity}</i> {selK.key.name}
                  </span>
                  <span className="key-place">{selB.name}</span>
                  <span className="muted">
                    {selK.info.room ?? selK.key.place} · {inv.count(selK.key.id)} on hand
                  </span>
                </div>
                <button className="x" onClick={() => setSel(null)} aria-label="Close">
                  <Icon name="close" />
                </button>
              </div>
              {selK.info.needs.length > 0 && (
                <p>
                  <span className="muted">Bring:</span> {selK.info.needs.map((n) => (n.count && n.count > 1 ? `${n.name} ×${n.count}` : n.name)).join(", ")}
                </p>
              )}
              <div className="rowx">
                <button className="primary" disabled={!inv.count(selK.key.id)} onClick={() => inv.runKey(selK.key.id)}>
                  Runnin' It
                </button>
                <button className="primary ghost" onClick={() => setDetails(true)}>
                  Details
                </button>
              </div>
            </div>
          ) : (
            <KeyDrawer k={selK.key} info={selK.info} inv={inv} crew={crew} onClose={() => (phone ? setDetails(false) : setSel(null))} />
          )}
        </div>
      )}
    </div>
  );
}
