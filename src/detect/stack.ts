// Reads the stack count the game prints in the bottom-right corner of an inventory slot
// ("4", "11", "18"…). Returns 1 when there's no number (a single item) or it can't be read.
import type { RGBA } from "./detector";

export type Box = [number, number, number, number];
const CELL = 62;
export const GW = 12, GH = 16; // glyph sample size

export interface Glyph { x1: number; y1: number; x2: number; y2: number; v: Float32Array }

/** Light grey/white, low saturation: the colour of the count text. */
function textMask(img: RGBA, x1: number, y1: number, x2: number, y2: number): Uint8Array {
  const w = x2 - x1, h = y2 - y1, m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = ((y1 + y) * img.width + x1 + x) * 4;
      const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mn >= 150 && mx - mn <= 55) m[y * w + x] = 1;
    }
  return m;
}

function components(m: Uint8Array, w: number, h: number) {
  const seen = new Uint8Array(w * h);
  const out: { x1: number; y1: number; x2: number; y2: number; n: number }[] = [];
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!m[s] || seen[s]) continue;
    let x1 = w, y1 = h, x2 = -1, y2 = -1, n = 0;
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const k = stack.pop()!, x = k % w, y = (k / w) | 0;
      n++;
      if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (m[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    out.push({ x1, y1, x2: x2 + 1, y2: y2 + 1, n });
  }
  return out;
}

/** Brightness of a glyph's box, scaled to GH rows keeping its shape, centred in GW columns. */
function sample(img: RGBA, x1: number, y1: number, x2: number, y2: number): Float32Array {
  const w = x2 - x1, h = y2 - y1, k = GH / h;
  const ow = Math.min(GW, Math.max(1, Math.round(w * k))), ox = Math.floor((GW - ow) / 2);
  const v = new Float32Array(GW * GH);
  for (let y = 0; y < GH; y++)
    for (let x = 0; x < ow; x++) {
      // area average of the source pixels under this cell
      const sx1 = x1 + (x * w) / ow, sx2 = x1 + ((x + 1) * w) / ow, sy1 = y1 + (y * h) / GH, sy2 = y1 + ((y + 1) * h) / GH;
      let sum = 0, cnt = 0;
      for (let yy = Math.floor(sy1); yy < Math.ceil(sy2); yy++)
        for (let xx = Math.floor(sx1); xx < Math.ceil(sx2); xx++) {
          const i = (yy * img.width + xx) * 4;
          sum += Math.min(img.data[i], img.data[i + 1], img.data[i + 2]);
          cnt++;
        }
      v[y * GW + ox + x] = cnt ? sum / cnt : 0;
    }
  let mean = 0;
  for (const a of v) mean += a;
  mean /= v.length;
  let sd = 0;
  for (let i = 0; i < v.length; i++) { v[i] -= mean; sd += v[i] * v[i]; }
  sd = Math.sqrt(sd) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= sd;
  return v;
}

/** The count's glyphs in the slot whose bottom-right corner is (right, bottom), right to left order fixed to left→right. */
export function glyphsAt(img: RGBA, right: number, bottom: number, scale: number): Glyph[] {
  const p = CELL * scale;
  const x1 = Math.max(0, Math.round(right - 0.62 * p)), x2 = Math.min(img.width, Math.round(right));
  const y1 = Math.max(0, Math.round(bottom - 0.4 * p)), y2 = Math.min(img.height, Math.round(bottom));
  const w = x2 - x1, h = y2 - y1;
  if (w < 4 || h < 4) return [];
  // The text sits on one line at the bottom: find its lowest row, keep only a band one digit
  // tall above it, so bright bits of the item's picture above the number are left out.
  const m = textMask(img, x1, y1, x2, y2);
  let bot = -1;
  for (let y = h - 1; y >= h - 0.22 * p && bot < 0; y--) {
    let n = 0;
    for (let x = Math.round(w * 0.5); x < w; x++) n += m[y * w + x];
    if (n >= 2) bot = y;
  }
  if (bot < 0) return [];
  const top = Math.max(0, Math.round(bot - 0.19 * p));
  for (let y = 0; y < h; y++) if (y < top || y > bot) for (let x = 0; x < w; x++) m[y * w + x] = 0;
  const comps = components(m, w, h).filter((c) => {
    const ch = c.y2 - c.y1, cw = c.x2 - c.x1;
    return ch >= 0.11 * p && cw <= 0.25 * p && c.n >= 6;
  });
  if (!comps.length) return [];
  // two digits that touch ("11") come out as one wide blob: split it where the fewest text pixels are
  for (let i = 0; i < comps.length; i++) {
    const c = comps[i], cw = c.x2 - c.x1, ch = c.y2 - c.y1;
    if (cw <= 0.8 * ch || cw > 0.25 * p) continue;
    let cut = -1, low = Infinity;
    for (let x = c.x1 + Math.round(cw * 0.3); x <= c.x1 + Math.round(cw * 0.7); x++) {
      let n = 0;
      for (let y = c.y1; y < c.y2; y++) n += m[y * w + x];
      if (n < low) { low = n; cut = x; }
    }
    comps.splice(i, 1, { ...c, x2: cut }, { ...c, x1: cut + 1 });
    i++;
  }
  // Count text sits on the slot's dark background: the pixels just around each digit are dark.
  // Bright bits of an item's picture (a white label, a pill bottle) aren't.
  const darkAround = (c: { x1: number; y1: number; x2: number; y2: number }) => {
    let dark = 0, all = 0;
    for (let y = c.y1 - 2; y <= c.y2 + 1; y++)
      for (let x = c.x1 - 2; x <= c.x2 + 1; x++) {
        const inside = y >= c.y1 && y < c.y2 && x >= c.x1 && x < c.x2;
        if (inside) continue;
        const ax = x1 + x, ay = y1 + y;
        if (ax < 0 || ay < 0 || ax >= img.width || ay >= img.height) continue;
        const i = (ay * img.width + ax) * 4;
        all++;
        if (Math.min(img.data[i], img.data[i + 1], img.data[i + 2]) < 130) dark++;
      }
    return all > 0 && dark / all >= 0.75;
  };
  for (let i = comps.length - 1; i >= 0; i--) if (!darkAround(comps[i])) comps.splice(i, 1);
  if (!comps.length) return [];
  comps.sort((a, b) => b.x2 - a.x2);
  const first = comps[0];
  if (first.x2 < w - 0.2 * p) return [];
  const chain = [first];
  for (const c of comps.slice(1)) {
    const last = chain[chain.length - 1];
    const gap = last.x1 - c.x2;
    if (gap < -1 || gap > 0.09 * p) continue;
    if (Math.abs(c.y2 - first.y2) > 0.05 * p || Math.abs((c.y2 - c.y1) - (first.y2 - first.y1)) > 0.06 * p) continue;
    chain.push(c);
  }
  chain.reverse();
  return chain.map((c) => ({ x1: x1 + c.x1, y1: y1 + c.y1, x2: x1 + c.x2, y2: y1 + c.y2, v: sample(img, x1 + c.x1, y1 + c.y1, x1 + c.x2, y1 + c.y2) }));
}

export type DigitTemplates = { d: number; v: number[] }[];

function ncc(a: Float32Array, b: number[]) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** Reads the number for a found item. zone: the grid box and scale; box: where the item was found.
 *  Any doubt (a digit that could be two things, a weak match) gives 1: better to undercount than
 *  to add items you don't have. */
export function readStack(img: RGBA, zoneBox: Box, scale: number, box: Box, templates: DigitTemplates): number {
  const p = CELL * scale;
  const col = Math.floor((box[2] - zoneBox[0] - 0.12 * p) / p);
  const row = Math.floor((box[3] - zoneBox[1] - 0.12 * p) / p);
  const glyphs = glyphsAt(img, zoneBox[0] + (col + 1) * p, zoneBox[1] + (row + 1) * p, scale);
  if (!glyphs.length || glyphs.length > 3) return 1;
  let n = 0;
  for (const g of glyphs) {
    const best = new Array(10).fill(-2);
    for (const t of templates) {
      const s = ncc(g.v, t.v);
      if (s > best[t.d]) best[t.d] = s;
    }
    const order = best.map((s, d) => [s, d]).sort((a, b) => b[0] - a[0]);
    if (order[0][0] < 0.88 || order[0][0] - order[1][0] < 0.05) return 1;
    n = n * 10 + order[0][1];
  }
  return n >= 2 ? n : 1;
}
