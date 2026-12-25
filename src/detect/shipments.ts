// Reads the game's Shipments window: which unlocks in the tree are already yours.
//
// The window is one big map you drag and zoom, so tiles can be any size and anywhere. An
// unlocked tile is a light grey square with its icon in colour and a white line running in from
// the branch. A locked one is a dark square: its icon is dimmed and grey, or in full colour once
// you can buy it. Each is compared with the art in shipments/tiles.png, which has the unlocked
// tile's background. Locked tiles are read so we can tell you what hasn't been checked yet.
import type { RGBA } from "./detector";

export interface ShipmentNode {
  id: string;
  requires: string[];
}

type Box = [number, number, number, number];

export interface ShipmentHit {
  id: string;
  score: number;
  box: Box;
}

export interface ShipmentRead {
  unlocked: ShipmentHit[];
  /** tiles we're sure are still locked */
  locked: string[];
  /** light tiles that were found but match nothing we know well enough */
  unknown: Box[];
}

export interface TileArt {
  id: string;
  /** every node this one needs, however far back */
  before: Set<string>;
  small: Float32Array;
  full: Float32Array;
  /** how it looks on a dark tile, in grey: dimmed, and at full strength */
  dim: DarkArt;
  bright: DarkArt;
}

interface DarkArt {
  small: Float32Array;
  full: Float32Array;
}

const FULL = 64;
const SMALL = 32;
const MIN_SCORE = 0.82;
/** art closer than this to the best match counts as the same picture (Mk2 and Mk3, ECU 1 to 3) */
const SAME = 0.03;
/** unrelated art this close to the best match makes a tile too unclear to count */
const RIVAL = 0.012;

const lum = (d: ArrayLike<number>, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/** Averages a square of the picture down (or up) to n x n and takes away its background colour. */
function sample(img: RGBA, x0: number, y0: number, w: number, h: number, n: number): Float32Array {
  const out = new Float32Array(n * n * 3);
  const steps = Math.max(1, Math.min(4, Math.round(w / n)));
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const o = (y * n + x) * 3;
      for (let sy = 0; sy < steps; sy++)
        for (let sx = 0; sx < steps; sx++) {
          const fx = Math.max(0, Math.min(img.width - 1.001, x0 + ((x + (sx + 0.5) / steps) * w) / n - 0.5));
          const fy = Math.max(0, Math.min(img.height - 1.001, y0 + ((y + (sy + 0.5) / steps) * h) / n - 0.5));
          const ix = Math.floor(fx), iy = Math.floor(fy), dx = fx - ix, dy = fy - iy;
          const i = (iy * img.width + ix) * 4, j = i + img.width * 4;
          for (let c = 0; c < 3; c++)
            out[o + c] += ((img.data[i + c] * (1 - dx) + img.data[i + 4 + c] * dx) * (1 - dy) + (img.data[j + c] * (1 - dx) + img.data[j + 4 + c] * dx) * dy) / (steps * steps);
        }
    }
  // the background is whatever colour most of the rim has
  for (let c = 0; c < 3; c++) {
    const rim: number[] = [];
    const a = Math.round(n * 0.06), b = n - 1 - a;
    for (let k = a; k <= b; k++) rim.push(out[(a * n + k) * 3 + c], out[(b * n + k) * 3 + c], out[(k * n + a) * 3 + c], out[(k * n + b) * 3 + c]);
    rim.sort((p, q) => p - q);
    const bg = rim[rim.length >> 1];
    for (let k = c; k < out.length; k += 3) out[k] -= bg;
  }
  return out;
}

/** How alike two n x n tiles are (1 = the same), leaving out the outermost pixels. */
function similar(a: Float32Array, b: Float32Array, n: number, dx: number, dy: number): number {
  const m = Math.max(2, Math.round(n * 0.05));
  let ab = 0, aa = 0, bb = 0;
  for (let y = m; y < n - m; y++) {
    if (y + dy < 0 || y + dy >= n) continue;
    for (let x = m; x < n - m; x++) {
      if (x + dx < 0 || x + dx >= n) continue;
      const i = (y * n + x) * 3, j = ((y + dy) * n + x + dx) * 3;
      for (let c = 0; c < 3; c++) {
        ab += a[i + c] * b[j + c];
        aa += a[i + c] * a[i + c];
        bb += b[j + c] * b[j + c];
      }
    }
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

export function buildTileArt(nodes: ShipmentNode[], atlas: RGBA, size: number, columns: number): TileArt[] {
  const needs = new Map(nodes.map((n) => [n.id, n.requires]));
  const before = (id: string, seen = new Set<string>()): Set<string> => {
    for (const r of needs.get(id) ?? []) if (!seen.has(r)) before(r, seen.add(r));
    return seen;
  };
  return nodes.map((n, i) => {
    const x = (i % columns) * size, y = Math.floor(i / columns) * size;
    const small = sample(atlas, x, y, size, size, SMALL), full = sample(atlas, x, y, size, size, FULL);
    const onDark = (opacity: number): DarkArt => ({ small: darken(small, opacity), full: darken(full, opacity) });
    return { id: n.id, before: before(n.id), small, full, dim: onDark(0.5), bright: onDark(1) };
  });
}

const TILE_LIGHT = [153, 151, 147];
const TILE_DARK = 47;

/** The icon as it looks on a dark tile, in grey and with that tile's background taken away. */
function darken(art: Float32Array, opacity: number): Float32Array {
  const out = new Float32Array(art.length / 3);
  for (let i = 0; i < out.length; i++) {
    const r = art[i * 3], g = art[i * 3 + 1], b = art[i * 3 + 2];
    if (Math.max(Math.abs(r), Math.abs(g), Math.abs(b)) < 8) continue;
    const icon = lum([r + TILE_LIGHT[0], g + TILE_LIGHT[1], b + TILE_LIGHT[2]], 0);
    // the game blends in linear light
    out[i] = (opacity * icon ** 2.2 + (1 - opacity) * TILE_DARK ** 2.2) ** (1 / 2.2) - TILE_DARK;
  }
  return out;
}

const toGrey = (rgb: Float32Array) => Float32Array.from({ length: rgb.length / 3 }, (_, i) => lum(rgb, i * 3));

/** Like similar(), for one-channel tiles, leaving out the corner that holds the tier marks. */
function similarGrey(a: Float32Array, b: Float32Array, n: number, dx: number, dy: number): number {
  const m = Math.max(2, Math.round(n * 0.06)), corner = Math.round(n * 0.24);
  let ab = 0, aa = 0, bb = 0;
  for (let y = m; y < n - m; y++) {
    if (y + dy < 0 || y + dy >= n) continue;
    for (let x = y < corner ? corner : m; x < n - m; x++) {
      if (x + dx < 0 || x + dx >= n) continue;
      const p = a[y * n + x], q = b[(y + dy) * n + x + dx];
      ab += p * q;
      aa += p * p;
      bb += q * q;
    }
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

/**
 * The tiles on the tree. Unlocked ones are light grey, each joined to the tree by a white line;
 * locked ones are a little darker than the tree.
 */
export function findTiles(img: RGBA, kind: "unlocked" | "locked"): Box[] {
  const { width: w, height: h, data } = img;
  const locked = kind === "locked";
  const [from, to] = locked ? [17, 57] : [120, 232];
  const light = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < light.length; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2];
    if (g > from && g < to && Math.max(r, g, b) - Math.min(r, g, b) < 26) light[i] = 1;
  }
  // Every tile has a straight top edge: light here, not light just above. A long gun can cover a
  // corner or cut an edge in two, so each piece of edge is measured down whichever side it ends at.
  const tree = (i: number) => {
    const p = i * 4, r = data[p], g = data[p + 1], b = data[p + 2];
    return g > (locked ? 57 : 45) && g < 118 && Math.max(r, g, b) - Math.min(r, g, b) < 26;
  };
  const min = Math.max(20, h * 0.03), max = h * 0.3;
  // a tile you can buy has a thin white outline, so look a little further out for the tree
  const out = locked ? Math.max(4, Math.round(h / 240)) : 3;
  const found: Box[] = [];
  /** How far a tile reaches down from here: icons may interrupt it, a stretch of tree ends it. */
  const down = (x: number, y: number) => {
    let last = y, gone = 0;
    for (let yy = y; yy < h && yy - y <= max; yy++) {
      const i = yy * w + x;
      if (light[i]) last = yy;
      gone = tree(i) ? gone + 1 : 0;
      if (gone > 3 && gone > (yy - y) * 0.12) break;
    }
    return last + 1 - y;
  };
  const tryBox = (x: number, y: number, size: number) => {
    if (size < min || size > max || x < 1 || x + size >= w || y + size >= h) return;
    if (found.some((f) => x < f[2] && x + size > f[0] && y < f[3] && y + size > f[1])) return;
    if ((locked ? isLockedTile : isTile)(img, light, x, y, size, size)) found.push([x, y, x + size, y + size]);
  };
  for (let y = 3; y < h - min; y++) {
    const row = y * w, lower = (y + 3) * w;
    for (let x = 4; x < w - 4; x++) {
      if (!light[row + x] || light[row + x - w]) continue;
      let e = x;
      while (e < w - 4 && light[row + e] && !light[row + e - w]) e++;
      if (e - x >= 5) {
        // corners are a little rounded, so take the sides from a few rows down
        let x1 = x, x2 = e;
        while (x1 > 4 && x - x1 < 4 && light[lower + x1 - 1]) x1--;
        while (x2 < w - 4 && x2 - e < 4 && light[lower + x2]) x2++;
        if (tree(lower + x1 - out)) tryBox(x1, y, down(x1 + 2, y));
        if (tree(lower + x2 - 1 + out)) {
          const size = down(x2 - 3, y);
          tryBox(x2 - size, y, size);
        }
      }
      x = e;
    }
  }
  // one zoom level, so every tile is the same size
  const sizes = found.map((b) => b[2] - b[0]).sort((a, b) => a - b);
  const mid = sizes[sizes.length >> 1];
  return found.filter((b) => Math.abs(b[2] - b[0] - mid) <= Math.max(3, mid * 0.12));
}

function isTile(img: RGBA, light: Uint8Array, x: number, y: number, bw: number, bh: number): boolean {
  const { width: w, height: h, data } = img;
  const at = (px: number, py: number) => lum(data, (py * w + px) * 4);
  // light all the way round, just inside the edge
  const a = Math.max(1, Math.round(bw * 0.03));
  let on = 0, all = 0;
  const lit: number[] = [];
  const side = (px: number, py: number) => {
    all++;
    if (!light[py * w + px]) return;
    on++;
    lit.push(at(px, py));
  };
  for (let k = a; k < bw - a; k++) {
    side(x + k, y + a);
    side(x + k, y + bh - 1 - a);
  }
  for (let k = a; k < bh - a; k++) {
    side(x + a, y + k);
    side(x + bw - 1 - a, y + k);
  }
  if (on < all * 0.8) return false;

  // dark all the way round, just outside it
  const o = Math.max(3, Math.round(bw * 0.07));
  if (x - o < 0 || y - o < 0 || x + bw + o >= w || y + bh + o >= h) return false;
  const rim: number[] = [];
  for (let k = 0; k < bw; k++) rim.push(at(x + k, y - o), at(x + k, y + bh - 1 + o));
  for (let k = 0; k < bh; k++) rim.push(at(x - o, y + k), at(x + bw - 1 + o, y + k));
  const dark = rim.sort((p, q) => p - q)[rim.length >> 1];
  const inside = lit.sort((p, q) => p - q)[lit.length >> 1];
  if (dark > 135 || inside - dark < 35 || rim.filter((v) => v < dark + 25).length < rim.length * 0.85) return false;

  // the white line, in the middle of the top or bottom edge
  const reach = Math.max(2, Math.round(bw * 0.06)), mx = x + (bw >> 1);
  const lineAt = (py: number) => {
    let top = 0;
    for (let k = mx - reach; k <= mx + reach; k++) top = Math.max(top, at(k, py));
    return top > dark + 45;
  };
  return lineAt(y - o) || lineAt(y + bh - 1 + o);
}

function isLockedTile(img: RGBA, dark: Uint8Array, x: number, y: number, bw: number, bh: number): boolean {
  const { width: w, height: h, data } = img;
  const ring = (d: number) => {
    const px: number[] = [];
    if (x - d < 0 || y - d < 0 || x + bw + d >= w || y + bh + d >= h) return px;
    for (let k = -d; k < bw + d; k++) px.push((y - d) * w + x + k, (y + bh - 1 + d) * w + x + k);
    for (let k = -d; k < bh + d; k++) px.push((y + k) * w + x - d, (y + k) * w + x + bw - 1 + d);
    return px;
  };
  const inner = ring(-Math.max(2, Math.round(bw * 0.05))), outer = ring(Math.max(3, Math.round(bw * 0.07)));
  if (!outer.length || inner.filter((i) => dark[i]).length < inner.length * 0.75) return false;
  const middle = (px: number[]) => px.map((i) => lum(data, i * 4)).sort((a, b) => a - b)[px.length >> 1];
  const tree = middle(outer);
  return tree - middle(inner) > 8 && outer.filter((i) => Math.abs(lum(data, i * 4) - tree) < 9).length > outer.length * 0.8;
}

/** The Shipments window covers the whole screen in one flat grey, which the game itself never does. */
export function isShipmentsOpen(img: RGBA): boolean {
  let grey = 0, all = 0;
  const step = Math.max(1, Math.round(img.height / 270));
  for (let y = 0; y < img.height; y += step)
    for (let x = 0; x < img.width; x += step) {
      const i = (y * img.width + x) * 4, r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      if (g >= 52 && g <= 92 && Math.max(r, g, b) - Math.min(r, g, b) <= 6) grey++;
      all++;
    }
  return grey > all * 0.5;
}

/** The unlocked tiles in this picture. Empty when the Shipments window isn't open. */
export function readShipments(img: RGBA, art: TileArt[]): ShipmentRead {
  const tiles: { box: Box; score: number; alike: TileArt[] }[] = [];
  const unknown: ShipmentRead["unknown"] = [];
  for (const box of findTiles(img, "unlocked")) {
    const [x1, y1, x2, y2] = box;
    const small = sample(img, x1, y1, x2 - x1, y2 - y1, SMALL);
    const full = sample(img, x1, y1, x2 - x1, y2 - y1, FULL);
    const near = (t: TileArt, a: Float32Array, b: Float32Array, n: number, reach: number) => {
      let best = 0;
      for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) best = Math.max(best, similar(a, b, n, dx, dy));
      return { t, s: best };
    };
    const short = art.map((t) => near(t, small, t.small, SMALL, 1)).sort((a, b) => b.s - a.s).filter((r, i, all) => i < 8 && r.s > all[0].s - 0.15);
    // the edge we found can be a pixel out either way, which matters when tiles are small
    const sizes = [full, ...[-0.03, 0.03].map((g) => {
      const m = (x2 - x1) * g;
      return sample(img, x1 - m, y1 - m, x2 - x1 + 2 * m, y2 - y1 + 2 * m, FULL);
    })];
    const ranked = short.map(({ t }) => ({ t, s: Math.max(...sizes.map((v) => near(t, v, t.full, FULL, 2).s)) })).sort((a, b) => b.s - a.s);
    if (!ranked.length || ranked[0].s < MIN_SCORE) {
      unknown.push(box);
      continue;
    }
    // Upgrades of one thing can share a picture. That's fine, because they follow each other.
    const [{ t: top, s: score }] = ranked;
    const kin = (t: TileArt) => t === top || t.before.has(top.id) || top.before.has(t.id);
    if (ranked.some((r) => !kin(r.t) && r.s > score - RIVAL)) {
      unknown.push(box);
      continue;
    }
    const alike = ranked.filter((r) => kin(r.t) && r.s >= score - SAME).map((r) => r.t).sort((a, b) => a.before.size - b.before.size);
    tiles.push({ box, score, alike });
  }
  // Upgrades unlock in order, so one tile showing a shared picture is at least the first of them,
  // two are the first two, and so on. This can fall short, but never claims too much.
  tiles.sort((a, b) => a.alike.length - b.alike.length);
  const used = new Set<string>();
  const unlocked: ShipmentHit[] = [];
  for (const { box, score, alike } of tiles) {
    const t = alike.find((k) => !used.has(k.id));
    if (!t) continue;
    used.add(t.id);
    unlocked.push({ id: t.id, score, box });
  }
  return { unlocked, locked: readLocked(img, art, unlocked), unknown };
}

/** a locked tile counts when it matches this well, or fairly well with nothing else close */
const MIN_DARK = 0.85;
const FAIR_DARK = 0.78;
const CLEAR_DARK = 0.07;

/** The tiles that are certainly locked. Unclear ones are left out, so they stay on the list to check. */
function readLocked(img: RGBA, art: TileArt[], unlocked: ShipmentHit[]): string[] {
  const seen: { top: TileArt; alike: TileArt[] }[] = [];
  for (const [x1, y1, x2, y2] of findTiles(img, "locked")) {
    const small = toGrey(sample(img, x1, y1, x2 - x1, y2 - y1, SMALL));
    const full = toGrey(sample(img, x1, y1, x2 - x1, y2 - y1, FULL));
    const near = (a: Float32Array, b: Float32Array, n: number, reach: number) => {
      let best = 0;
      for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) best = Math.max(best, similarGrey(a, b, n, dx, dy));
      return best;
    };
    const ranked = art
      .map((t) => ({ t, s: Math.max(near(small, t.dim.small, SMALL, 1), near(small, t.bright.small, SMALL, 1)) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, 8)
      .map(({ t }) => ({ t, s: Math.max(near(full, t.dim.full, FULL, 2), near(full, t.bright.full, FULL, 2)) }))
      .sort((a, b) => b.s - a.s);
    const [{ t: top, s }] = ranked;
    const kin = (t: TileArt) => t === top || t.before.has(top.id) || top.before.has(t.id);
    const rival = ranked.find((r) => !kin(r.t))?.s ?? 0;
    if (s < FAIR_DARK || (s < MIN_DARK && s - rival < CLEAR_DARK)) continue;
    seen.push({ top, alike: ranked.filter((r) => r.s > s - SAME).map((r) => r.t) });
  }
  const locked = new Set<string>();
  const open = new Set(unlocked.map((u) => u.id));
  for (const { top, alike } of seen) {
    if (alike.length === 1) {
      if (!open.has(top.id)) locked.add(top.id);
      continue;
    }
    // Pictures that look alike can only be told apart when every one of them is on screen: the
    // unlocked ones were already counted from the start, so the rest are the locked ones.
    const group = new Set(alike);
    const dark = seen.filter((o) => o.alike.length === alike.length && o.alike.every((t) => group.has(t))).length;
    const light = alike.filter((t) => open.has(t.id)).length;
    if (dark + light === alike.length) for (const t of alike) if (!open.has(t.id)) locked.add(t.id);
  }
  return [...locked];
}

/**
 * What the scan still has to see before we know every unlock was caught. Something locked settles
 * everything after it too, so only the next step of each branch can be missing.
 */
export function stillToCheck(nodes: ShipmentNode[], unlocked: string[], locked: Iterable<string>): string[] {
  const have = new Set(unlocked), shut = new Set(locked);
  return nodes.filter((n) => !have.has(n.id) && !shut.has(n.id) && n.requires.every((r) => have.has(r))).map((n) => n.id);
}

/** Adds unlocks to a list along with everything they need first. Gives back only the new ones. */
export function newUnlocks(nodes: ShipmentNode[], have: string[], found: string[]): string[] {
  const needs = new Map(nodes.map((n) => [n.id, n.requires]));
  const old = new Set(have), fresh = new Set<string>();
  const add = (id: string) => {
    if (fresh.has(id) || !needs.has(id)) return;
    if (!old.has(id)) fresh.add(id);
    else return;
    needs.get(id)!.forEach(add);
  };
  found.forEach(add);
  return [...fresh];
}
