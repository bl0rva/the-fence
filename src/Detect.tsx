import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TIERS, iconUrl, money, progressOf, setNickname, type Collection, type GameData, type Tier } from "./data";
import type { Inventory } from "./inventory";
import { DetectorPool, type DetectResult, type TableHit } from "./detect/pool";
import type { RGBA } from "./detect/detector";
import { useLocal } from "./store";
import { usePhone } from "./usePhone";
import TableView, { readySets } from "./TableView";
import { useTable } from "./tableTrack";
import { readTable } from "./detect/table";
import { playChime, unlockChime } from "./chime";

const TIER_COLOR: Record<Tier, string> = { basic: "#6fd3a0", purple: "#b98cff", gold: "#f3c35b" };
const KEY_COLOR = "#5fd0ff";
const RATES = [
  { label: "Eco (every 2 s)", ms: 2000 },
  { label: "1 per second", ms: 1000 },
  { label: "As fast as possible", ms: 0 },
];

// phone browsers have no screen sharing
const canShare = !!navigator.mediaDevices?.getDisplayMedia;

let pool: Promise<DetectorPool> | null = null;

function getPool(data: GameData) {
  pool ??= fetch(new URL("data/distractors.json", new URL(import.meta.env.BASE_URL, location.href)).href)
    .then((r) => r.json())
    .then(async (d: string[]) => {
      const p = new DetectorPool([...data.catalog.items.map((i) => i.id), ...data.keys.map((k) => k.id)], d);
      await p.ready;
      return p;
    });
  return pool;
}

// Timers in a Web Worker keep ticking when the site's tab is in the background or covered by the
// game; timers on the page itself get slowed to about once a minute by the browser after a while.
let ticker: Worker | null = null;
let tickId = 0;
const waiting = new Map<number, () => void>();
function sleep(ms: number): Promise<void> {
  if (!ticker) {
    try {
      const src = "onmessage=(e)=>setTimeout(()=>postMessage(e.data.id),e.data.ms)";
      ticker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
      ticker.onmessage = (e) => {
        waiting.get(e.data)?.();
        waiting.delete(e.data);
      };
    } catch {
      return new Promise((r) => setTimeout(r, ms));
    }
  }
  const id = ++tickId;
  return new Promise((r) => {
    waiting.set(id, r);
    ticker!.postMessage({ id, ms });
  });
}

// Grab a frame straight from the shared screen. ImageCapture reads the stream itself, so it keeps
// working when the page isn't visible; the hidden <video> is the fallback.
interface GrabCapture { grabFrame(): Promise<ImageBitmap> }
async function grab(track: MediaStreamTrack | undefined, v: HTMLVideoElement | null): Promise<{ src: CanvasImageSource; w: number; h: number; close?: () => void } | null> {
  const IC = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => GrabCapture }).ImageCapture;
  if (track && IC && track.readyState === "live") {
    try {
      const bmp = await new IC(track).grabFrame();
      return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch {
      /* fall back to the video */
    }
  }
  if (v && v.videoWidth) return { src: v, w: v.videoWidth, h: v.videoHeight };
  return null;
}

function frameOf(source: CanvasImageSource, w: number, h: number): { img: RGBA; canvas: HTMLCanvasElement } {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h);
  return { img: { width: w, height: h, data: d.data }, canvas };
}

export default function DetectPage({ data, inv, onLive }: { data: GameData; inv: Inventory; onLive?: (live: boolean) => void }) {
  const [status, setStatus] = useState("Loading the item recognizer…");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DetectResult | null>(null);
  const [shot, setShot] = useState<HTMLCanvasElement | null>(null);
  const [live, setLive] = useState(false);
  const [rate, setRate] = useState(1000);
  const [auto, setAuto] = useLocal("fence.autoMark", true);
  const [marked, setMarked] = useState(false);
  const [drag, setDrag] = useState(false);
  const phone = usePhone();
  const fileRef = useRef<HTMLInputElement>(null);
  const viewRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const autoRef = useRef(auto);
  autoRef.current = auto;

  useEffect(() => {
    let gone = false;
    const t0 = performance.now();
    getPool(data)
      .then(() => {
        if (gone) return;
        setReady(true);
        setStatus(`Ready (${((performance.now() - t0) / 1000).toFixed(1)} s to load ${data.catalog.items.length + data.keys.length} item and key icons). Everything runs on this device; no image leaves it.`);
      })
      .catch((e) => setStatus(`The recognizer failed to load: ${e}`));
    return () => {
      gone = true;
    };
  }, [data]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const d of result?.detections ?? []) c[d.id] = (c[d.id] ?? 0) + (d.count ?? 1);
    return c;
  }, [result]);

  // the live loop keeps one copy of run(); read the tracker through a ref so it's never stale
  const invRef = useRef(inv);
  invRef.current = inv;
  // what the last live frame added on its own, so the next frame can take back a fluke
  const bumpRef = useRef<{ id: string; from: number; to: number; zones: string; ttl: number }[]>([]);
  const [added, setAdded] = useState<{ id: string; n: number; at: number }[]>([]);
  const noteAdded = (list: { id: string; n: number }[]) => {
    if (list.length) setAdded((a) => [...list.map((x) => ({ ...x, at: Date.now() })), ...a].slice(0, 8));
  };
  const [pip, setPip] = useState<Window | null>(null);
  const [miniView, setMiniView] = useState<"live" | "table">("live");
  const [chime, setChime] = useLocal("fence.chime", true);
  // when a set was last packed: a frame grabbed before that still shows its items
  const packedAt = useRef(0);

  // the sets on your collection table, read when its screen is open
  const { table, see, pick, markPacked } = useTable(data, inv);
  const [atTable, setAtTable] = useState(false);
  const atTableRef = useRef(false);
  const [lastPacked, setLastPacked] = useState<Collection | null>(null);
  const packSet = (c: Collection) => {
    packedAt.current = performance.now();
    bumpRef.current = [];
    invRef.current.pack(c.id, c.items);
    setLastPacked(c);
  };

  // tell you when a set on the table can be packed
  const [finished, setFinished] = useState<number | null>(null);
  const complete = useMemo(
    () => readySets(table, data, inv),
    [table, data, inv],
  );
  const completeRef = useRef(complete);
  const undoing = useRef(false);
  useEffect(() => {
    const fresh = complete.filter((id) => !completeRef.current.includes(id));
    completeRef.current = complete;
    setFinished((f) => (f != null && !complete.includes(f) ? null : f));
    const quiet = undoing.current;
    undoing.current = false;
    if (!live || quiet || !fresh.length) return;
    setFinished(fresh[fresh.length - 1]);
    if (chime) playChime();
  }, [complete, live, chime]);

  const markFound = (c: Record<string, number>) => {
    const t = invRef.current;
    for (const [id, n] of Object.entries(c)) if (t.count(id) < n) t.set(id, n);
  };

  function onTable(hit: TableHit | null) {
    if (!!hit !== atTableRef.current) {
      atTableRef.current = !!hit;
      setAtTable(!!hit);
      if (hit) setMiniView("table");
    }
    const read = hit && readTable(hit.zone, hit.cells, data.catalog.collections);
    if (!read) return;
    const packed = see(read);
    if (packed) packSet(packed);
    if (!autoRef.current) return;
    // items already placed on the table are yours, even if the scan never saw them
    for (const i of data.catalog.collections[read.set].items)
      if (read.placed.includes(i.id) && invRef.current.count(i.id) < i.quantity) invRef.current.set(i.id, i.quantity);
  }

  async function run(source: CanvasImageSource, w: number, h: number, reset: boolean, fromLive = false) {
    const grabbedAt = performance.now();
    const { img, canvas } = frameOf(source, w, h);
    setBusy(true);
    try {
      const r = await (await getPool(data)).detect(img, reset, fromLive ? onTable : undefined);
      setShot(canvas);
      setResult(r);
      setMarked(false);
      if (autoRef.current && grabbedAt >= packedAt.current) {
        const c: Record<string, number> = {};
        for (const d of r.detections) c[d.id] = (c[d.id] ?? 0) + (d.count ?? 1);
        if (fromLive) {
          // Found items are added straight away. For the next few scans, if the same inventory
          // shows fewer of an item we just added (a dragged item shows a second copy under the
          // cursor for a moment), that addition is taken back.
          const t = invRef.current;
          const zones = r.zones.map((z) => z.key).sort().join();
          const now: Record<string, number> = {};
          const keep: typeof bumpRef.current = [];
          for (const b of reset ? [] : bumpRef.current) {
            const seen = c[b.id] ?? 0;
            if (b.zones === zones && seen < b.to && t.count(b.id) === b.to) {
              t.set(b.id, Math.max(b.from, seen));
              now[b.id] = Math.max(b.from, seen);
            } else if (b.ttl > 1) keep.push({ ...b, ttl: b.ttl - 1 });
          }
          const bumps: typeof bumpRef.current = [];
          for (const [id, n] of Object.entries(c)) {
            const have = now[id] ?? t.count(id);
            if (have < n) {
              bumps.push({ id, from: have, to: n, zones, ttl: 3 });
              t.set(id, n);
            }
          }
          bumpRef.current = [...keep.filter((k) => !bumps.some((b) => b.id === k.id)), ...bumps];
          noteAdded(bumps.map((b) => ({ id: b.id, n: b.to })));
        } else markFound(c);
        setMarked(true);
      }
      setStatus(
        r.zones.length
          ? `Checked in ${(r.ms / 1000).toFixed(1)} s · ${r.zones.map((z) => z.label).join(" + ")} found`
          : "No inventory found. Open your bag, a storage or the car trunk in game, then try again.",
      );
    } catch (e) {
      setStatus(`Something went wrong: ${e}`);
    } finally {
      setBusy(false);
    }
  }

  async function openFile(f: File | Blob) {
    if (!f.type.startsWith("image/")) return setStatus("That file isn't an image.");
    const bmp = await createImageBitmap(f);
    await run(bmp, bmp.width, bmp.height, true);
  }

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f && ready) openFile(f);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  // draw screenshot + frames
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !shot || !result) return;
    view.width = shot.width;
    view.height = shot.height;
    const ctx = view.getContext("2d")!;
    ctx.drawImage(shot, 0, 0);
    const lw = Math.max(2, Math.round(shot.height / 360));
    ctx.setLineDash([lw * 3, lw * 2]);
    ctx.strokeStyle = "rgba(255,255,255,.55)";
    ctx.lineWidth = lw;
    for (const z of result.zones) ctx.strokeRect(z.box[0], z.box[1], z.box[2] - z.box[0], z.box[3] - z.box[1]);
    ctx.setLineDash([]);
    for (const d of result.detections) {
      const tier = data.itemsById.get(d.id)?.tier ?? "basic";
      ctx.strokeStyle = data.keysById.has(d.id) ? KEY_COLOR : TIER_COLOR[tier];
      ctx.lineWidth = lw * 1.5;
      const pad = lw * 2;
      ctx.strokeRect(d.box[0] - pad, d.box[1] - pad, d.box[2] - d.box[0] + pad * 2, d.box[3] - d.box[1] + pad * 2);
      if ((d.count ?? 1) > 1) {
        // the stack count we read, so you can check it against the game
        const fs = Math.max(12, lw * 7);
        ctx.font = `800 ${fs}px sans-serif`;
        const label = `×${d.count}`;
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = ctx.strokeStyle as string;
        ctx.fillRect(d.box[0] - pad, d.box[1] - pad, tw + lw * 4, fs + lw * 2);
        ctx.fillStyle = "#10140a";
        ctx.fillText(label, d.box[0] - pad + lw * 2, d.box[1] - pad + fs - lw * 0.5);
      }
    }
  }, [shot, result, data]);

  // live capture loop
  useEffect(() => {
    if (!live) return;
    let stop = false;
    let first = true;
    const loop = async () => {
      while (!stop) {
        const t = performance.now();
        const f = await grab(streamRef.current?.getVideoTracks()[0], videoRef.current);
        if (f && !stop) {
          await run(f.src, f.w, f.h, first, true);
          f.close?.();
          first = false;
        }
        const wait = Math.max(50, rate - (performance.now() - t));
        await sleep(wait);
      }
    };
    loop();
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, rate]);

  async function startShare() {
    unlockChime();
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false });
      streamRef.current = stream;
      const v = document.createElement("video");
      v.muted = true;
      v.srcObject = stream;
      await v.play();
      videoRef.current = v;
      stream.getVideoTracks()[0].addEventListener("ended", stopShare);
      setLive(true);
    } catch {
      setStatus(
        "Screen sharing isn't available here. If you're viewing this inside Claude, sharing is blocked: upload or paste a screenshot instead (F12 in Steam, or Win+Shift+S).",
      );
    }
  }

  async function openMini() {
    const dpip = (window as unknown as { documentPictureInPicture?: { requestWindow(o: { width: number; height: number }): Promise<Window> } }).documentPictureInPicture;
    if (!dpip) {
      setStatus("Your browser can't pop out a mini window. It works in Chrome and Edge on PC.");
      return;
    }
    const w = await dpip.requestWindow({ width: 340, height: 420 });
    for (const el of document.querySelectorAll('link[rel="stylesheet"], style')) w.document.head.appendChild(el.cloneNode(true));
    w.document.body.className = "mini-body";
    w.addEventListener("pagehide", () => setPip(null));
    setPip(w);
  }

  function stopShare() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    videoRef.current = null;
    setLive(false);
    atTableRef.current = false;
    setAtTable(false);
    bumpRef.current = [];
  }

  useEffect(() => stopShare, []);
  useEffect(() => onLive?.(live), [live, onLive]);

  const qty = (list: DetectResult["detections"]) => list.reduce((a, d) => a + (d.count ?? 1), 0);
  const byTier = (t: Tier) => qty((result?.detections ?? []).filter((d) => data.itemsById.get(d.id)?.tier === t));
  const byZone = (k: string) => qty((result?.detections ?? []).filter((d) => d.zone === k));
  const keysFound = qty((result?.detections ?? []).filter((d) => data.keysById.has(d.id)));
  const itemsFound = qty(result?.detections ?? []) - keysFound;

  // sets the found items belong to, with what's still missing (counting your tracker too)
  const sets = useMemo(() => {
    const ids = new Set(Object.keys(counts));
    const count = (id: string) => Math.max(inv.count(id), counts[id] ?? 0);
    return data.catalog.collections
      .filter((c) => c.items.some((i) => ids.has(i.id)))
      .map((c) => ({ c, p: progressOf(c, count) }))
      .sort((a, b) => b.p.ratio - a.p.ratio);
  }, [counts, data, inv]);

  const mini = pip
    ? createPortal(
        <div className="mini">
          <div className="mini-head">
            <span className={live ? "mini-state on" : "mini-state"}>{live ? (atTable ? "● At the table" : busy ? "● Scanning" : "● Live") : "○ Not sharing"}</span>
            {live ? (
              <button className="danger" onClick={stopShare}>Stop</button>
            ) : (
              <button className="primary" onClick={() => pip.close()}>Close</button>
            )}
          </div>
          <div className="mini-tabs">
            <button className={miniView === "live" ? "on" : ""} onClick={() => setMiniView("live")}>
              Scan
            </button>
            <button className={miniView === "table" ? "on" : ""} onClick={() => setMiniView("table")}>
              Table{complete.length > 0 && <b>{complete.length}</b>}
            </button>
            <button
              className="mini-sound"
              aria-pressed={chime}
              title="Play a sound when a set on your table is ready to pack"
              onClick={() => {
                unlockChime();
                setChime(!chime);
              }}
            >
              Sound {chime ? "on" : "off"}
            </button>
          </div>
          {miniView === "table" ? (
            <TableView
              data={data}
              inv={inv}
              table={table}
              lastPacked={lastPacked}
              onPick={pick}
              onPack={(c) => {
                packSet(c);
                markPacked(c.id, true);
              }}
              onUndo={() => {
                undoing.current = true;
                inv.unpackLast((id) => data.catalog.collections[id].items);
                if (lastPacked) markPacked(lastPacked.id, false);
                setLastPacked(null);
              }}
            />
          ) : (
          <>
          {finished != null && (
            <button className="mini-finished" onClick={() => { setMiniView("table"); setFinished(null); }}>
              <strong>{setNickname(finished)} is ready to pack</strong>
              <span>See it in Table</span>
            </button>
          )}
          {result && live && (
            <p className="mini-line">
              {result.zones.length ? result.zones.map((z) => z.label).join(" + ") : "No inventory open"} · {itemsFound} items · {keysFound} keys
            </p>
          )}
          <h4>Just added</h4>
          {added.length === 0 && <p className="muted mini-line">Nothing yet. Open your bag or a storage in game.</p>}
          <ul className="mini-list">
            {added.map((a) => (
              <li key={a.id + a.at}>
                <img src={iconUrl(a.id)} alt="" />
                <span>{data.itemsById.get(a.id)?.name ?? (data.keysById.get(a.id) ? `${data.keysById.get(a.id)!.place} key` : a.id)}</span>
                <b>×{a.n}</b>
              </li>
            ))}
          </ul>
          </>
          )}
        </div>,
        pip.document.body,
      )
    : null;

  return (
    <>
      {mini}
      <section className="toolbar detect-bar">
        <h1 className="title" style={{ marginBottom: 10 }}>Scan</h1>
        <div className="controls">
          <button className="primary" disabled={!ready || busy} onClick={() => fileRef.current?.click()}>
            {phone ? "Pick a screenshot" : "Upload screenshot"}
          </button>
          {!canShare ? null : !live ? (
            <button className="primary ghost" disabled={!ready} onClick={startShare}>
              Share your game window
            </button>
          ) : (
            <>
              <button className="danger" onClick={stopShare}>
                Stop sharing
              </button>
              {!pip && (
                <button className="primary ghost" onClick={openMini}>
                  Pop out mini window
                </button>
              )}
            </>
          )}
          {canShare && <label className="select">
            Speed
            <select value={rate} onChange={(e) => setRate(Number(e.target.value))}>
              {RATES.map((r) => (
                <option key={r.ms} value={r.ms}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>}
          <label className="check">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            Add found items to my tracker automatically
            <small className="muted"> (turn off while looting crates or bodies)</small>
          </label>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) openFile(f);
              e.target.value = "";
            }}
          />
        </div>
        <p className="hint">
          {busy ? "Checking… " : ""}
          {status}
        </p>
      </section>

      {!result && (
        <div
          className={drag ? "drop on" : "drop"}
          onClick={phone && ready ? () => fileRef.current?.click() : undefined}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const f = e.dataTransfer.files[0];
            if (f && ready) openFile(f);
          }}
        >
          <strong>{phone ? "Pick a ROB RUN screenshot from your photos" : "Drop a ROB RUN screenshot here, or paste one with Ctrl+V"}</strong>
          <span>Open your bag, a storage or the car trunk in game first. Collection items get framed in their tier's colour, keys in blue.</span>
        </div>
      )}

      {result && (
        <div className="detect-grid">
          <div className="shot">
            <canvas ref={viewRef} />
          </div>
          <aside className="side">
            <div className="stats">
              <div className="stat">
                <span className="stat-value">{itemsFound}</span>
                <span className="stat-label">Collection items to keep</span>
              </div>
              <div className="stat">
                <span className="stat-value" style={{ color: KEY_COLOR }}>{keysFound}</span>
                <span className="stat-label">Keys</span>
              </div>
              {TIERS.map((t) => (
                <div className="stat" key={t.tier}>
                  <span className="stat-value" style={{ color: TIER_COLOR[t.tier] }}>
                    {byTier(t.tier)}
                  </span>
                  <span className="stat-label">{t.title}</span>
                </div>
              ))}
              {result.zones.map((z) => (
                <div className="stat" key={z.key}>
                  <span className="stat-value">{byZone(z.key)}</span>
                  <span className="stat-label">{z.label}</span>
                </div>
              ))}
            </div>
            {result.detections.length > 0 && (
              <button
                className="primary wide"
                disabled={marked}
                onClick={() => {
                  markFound(counts);
                  setMarked(true);
                }}
              >
                {marked ? "Marked in your tracker ✓" : "Mark these as found in my tracker"}
              </button>
            )}
            <h3>Sets these items are part of</h3>
            {sets.length === 0 && <p className="muted">No collection items in this screenshot.</p>}
            <ul className="sets">
              {sets.map(({ c, p }) => {
                const reward = TIERS.find((t) => t.tier === c.tier)!.reward;
                return (
                  <li key={c.id}>
                    <div className="set-head">
                      <strong style={{ color: TIER_COLOR[c.tier] }}>{setNickname(c.id)}</strong>
                      <span className="muted">
                        {p.complete ? "Ready to pack" : `${Math.round(p.ratio * 100)}%`} · {money(reward)}
                      </span>
                    </div>
                    <div className="set-items">
                      {c.items.map((ri) => {
                        const have = Math.max(inv.count(ri.id), counts[ri.id] ?? 0);
                        const done = have >= ri.quantity;
                        return (
                          <span key={ri.id} className={done ? "pill done" : counts[ri.id] ? "pill here" : "pill"} title={data.itemsById.get(ri.id)?.name}>
                            <img src={iconUrl(ri.id)} alt="" />
                            {ri.quantity > 1 && <small>{Math.min(have, ri.quantity)}/{ri.quantity}</small>}
                          </span>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="hint">Bright icons: found here or already in your tracker. Faded icons: still missing.</p>
          </aside>
        </div>
      )}
    </>
  );
}
