// What an account keeps in step across devices, and how two copies are merged.
//
// Progress is split into small entries (one per item, one per map pin, one per setting), each with
// the time it last changed. The newest change to an entry wins, so your phone and PC can both make
// changes, even offline, without one overwriting everything the other did.

export interface Entry {
  v: string; // JSON; "null" when empty or removed
  t: number; // when it changed
}
export type Entries = Record<string, Entry>;

/** Settings and lists that sync as one piece. View settings (filters, layout, snow) stay on each device. */
const WHOLE: Record<string, string> = {
  packed: "fence.packed",
  runs: "fence.keyRuns",
  name: "fence.name",
  crew: "fence.liveCrew",
  server: "fence.pinnedServer",
  "sent.unlocked": "fence.sent.unlocked",
  "sent.cars": "fence.sent.cars",
  "sent.settlement": "fence.sent.settlement",
  "sent.plot": "fence.sent.plot",
  "map.fixes": "fence.map.anchors.v3",
};
/** Objects that sync piece by piece: "i:vip_key_5", "p:lx3k". */
const SPLIT: Record<string, string> = { "i:": "robrun.inventory.v1", "p:": "fence.mapPins" };
const EMPTY = new Set(["null", '""', "[]", "{}", "0"]);

/** Kept outside the "fence." keys so a backup file never carries it to another browser. */
const SHADOW = "fencesync.v1";
const SPARE = "fencesync.spare";

/** This device's record of the account: which account, and every entry with its time. */
interface Shadow {
  uid: string;
  e: Entries;
}

export function readShadow(): Shadow | null {
  try {
    const s = JSON.parse(localStorage.getItem(SHADOW) ?? "null");
    return s && typeof s.uid === "string" && s.e ? s : null;
  } catch {
    return null;
  }
}
const writeShadow = (s: Shadow) => localStorage.setItem(SHADOW, JSON.stringify(s));
export const dropShadow = () => localStorage.removeItem(SHADOW);

/** This browser's progress as entry values. Empty ones are left out. */
export function localValues(get: (key: string) => string | null = (k) => localStorage.getItem(k)): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, key] of Object.entries(WHOLE)) {
    const raw = get(key);
    if (raw && !EMPTY.has(raw)) out[id] = raw;
  }
  for (const [prefix, key] of Object.entries(SPLIT)) {
    try {
      for (const [k, v] of Object.entries(JSON.parse(get(key) ?? "{}"))) {
        const s = JSON.stringify(v);
        if (!EMPTY.has(s)) out[prefix + k] = s;
      }
    } catch {
      /* unreadable: treat as empty */
    }
  }
  return out;
}

const valuesOf = (e: Entries) => Object.fromEntries(Object.entries(e).filter(([, x]) => x.v !== "null").map(([k, x]) => [k, x.v]));

/** True if two sets of values match. The crew doesn't count: signing out leaves it. */
export function sameProgress(a: Record<string, string>, b: Record<string, string>) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  keys.delete("crew");
  return [...keys].every((k) => a[k] === b[k]);
}

/** True if there's more here than a name and a crew. */
export const hasProgress = (v: Record<string, string>) => Object.keys(v).some((k) => k !== "name" && k !== "crew" && k !== "server");

/** Puts values into this browser and tells the running page about every key that changed. */
function writeValues(values: Record<string, string>) {
  const next: Record<string, string | null> = {};
  for (const [id, key] of Object.entries(WHOLE)) next[key] = values[id] ?? null;
  for (const [prefix, key] of Object.entries(SPLIT)) {
    const parts = Object.entries(values).filter(([k]) => k.startsWith(prefix));
    next[key] = parts.length ? `{${parts.map(([k, v]) => `${JSON.stringify(k.slice(prefix.length))}:${v}`).join(",")}}` : null;
  }
  const now = localValues();
  const changed = Object.keys(next).filter((key) => {
    const ids = [...new Set([...Object.keys(now), ...Object.keys(values)])];
    const split = Object.entries(SPLIT).find(([, k]) => k === key);
    const mine = split ? ids.filter((id) => id.startsWith(split[0])) : ids.filter((id) => WHOLE[id] === key);
    return mine.some((id) => now[id] !== values[id]);
  });
  for (const key of changed) {
    const v = next[key];
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, v);
  }
  for (const key of changed) {
    window.dispatchEvent(new StorageEvent("storage", { key, newValue: next[key] })); // useInventory
    window.dispatchEvent(new CustomEvent("fence-local", { detail: key })); // useLocal
  }
}

/** Notes what changed in this browser since last time. Returns true if anything did. */
export function collect(uid: string): boolean {
  const shadow = readShadow();
  if (!shadow || shadow.uid !== uid) return false;
  const now = localValues();
  let changed = false;
  for (const k of new Set([...Object.keys(now), ...Object.keys(shadow.e)])) {
    const v = now[k] ?? "null";
    const old = shadow.e[k];
    if ((old?.v ?? "null") === v) continue;
    // always later than the change it replaces, even if this device's clock runs behind
    shadow.e[k] = { v, t: Math.max(Date.now(), (old?.t ?? 0) + 1) };
    changed = true;
  }
  if (changed) writeShadow(shadow);
  return changed;
}

const newer = (a: Entry, b: Entry | undefined) => !b || a.t > b.t || (a.t === b.t && a.v > b.v);

/** Takes in the account's newer entries. */
export function takeIn(uid: string, remote: Entries) {
  collect(uid);
  const shadow = readShadow();
  if (!shadow || shadow.uid !== uid) return;
  let changed = false;
  for (const [k, r] of Object.entries(remote)) {
    if (!newer(r, shadow.e[k])) continue;
    shadow.e[k] = { v: r.v, t: r.t };
    changed = true;
  }
  if (!changed) return;
  writeShadow(shadow);
  writeValues(valuesOf(shadow.e));
}

/** The entries the account doesn't have yet. */
export function toSend(uid: string, remote: Entries): Entries {
  const shadow = readShadow();
  if (!shadow || shadow.uid !== uid) return {};
  return Object.fromEntries(Object.entries(shadow.e).filter(([k, e]) => newer(e, remote[k])));
}

/** Starts following an account with the account's copy, this browser's copy, or whichever one exists. */
export function link(uid: string, remote: Entries, keep: "account" | "device") {
  const mine = localValues();
  const theirs = valuesOf(remote);
  if (keep === "account") {
    if (hasProgress(mine) && !sameProgress(mine, theirs)) saveSpare(mine);
    writeShadow({ uid, e: { ...remote } });
    writeValues(theirs);
    return;
  }
  if (hasProgress(theirs) && !sameProgress(mine, theirs)) saveSpare(theirs);
  // keep the account's name, crew and server where this browser has none
  for (const k of ["name", "crew", "server"]) if (!mine[k] && theirs[k]) mine[k] = theirs[k];
  writeShadow({ uid, e: { ...remote } });
  writeValues(mine);
  collect(uid);
}

/** The copy that wasn't kept, so a wrong choice can be undone. */
function saveSpare(values: Record<string, string>) {
  localStorage.setItem(SPARE, JSON.stringify({ at: Date.now(), values }));
}
export function readSpare(): { at: number; values: Record<string, string> } | null {
  try {
    return JSON.parse(localStorage.getItem(SPARE) ?? "null");
  } catch {
    return null;
  }
}
/** Swaps the spare copy in and keeps the current one as the new spare. */
export function swapSpare() {
  const spare = readSpare();
  if (!spare) return;
  const mine = localValues();
  saveSpare(mine);
  writeValues({ ...spare.values, ...(mine.crew ? { crew: mine.crew } : {}) });
}

/** How much is in a copy, for the "which one?" question. */
export function describe(v: Record<string, string>) {
  const items = Object.keys(v).filter((k) => k.startsWith("i:")).length;
  const packed = v.packed ? (JSON.parse(v.packed) as unknown[]).length : 0;
  const pins = Object.keys(v).filter((k) => k.startsWith("p:")).length;
  const s = (n: number, w: string) => (n ? `${n} ${w}${n > 1 ? "s" : ""}` : "");
  return [s(items, "item"), s(packed, "packed set"), s(pins, "map pin")].filter(Boolean).join(", ") || "settings only";
}
export const describeRemote = (e: Entries) => describe(valuesOf(e));
export const remoteValues = valuesOf;
