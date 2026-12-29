import { readStack, type DigitTemplates } from "./stack";
// Item recognition for ROB RUN inventory screenshots.
//
// A TypeScript port of the approach in RobRun Collections Helper's detector.py
// (https://github.com/LCozzoli/RobRunCollectionsHelper, GPL-3.0):
//  1. find the inventory grids from their regular lattice of cell dividers,
//  2. rescale each grid to UI scale 1,
//  3. match every collection icon with masked normalized cross-correlation
//     (coarse pass at half size, precise pass at full size, colour check),
//  4. reject look-alikes using non-collection "distractor" icons.
// It runs on plain pixel arrays, so it works in a Web Worker or in Node.

export interface RGBA {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

export interface Detection {
  id: string;
  zone: "bag" | "trunk";
  score: number;
  box: [number, number, number, number]; // screenshot pixels, x1 y1 x2 y2
  /** how many are stacked in that slot (1 when there's no number) */
  count?: number;
}

export interface Zone {
  key: "bag" | "trunk";
  label: string;
  box: [number, number, number, number];
}

export interface Result {
  zones: Zone[];
  detections: Detection[];
  ms: number;
}

const SCALES = [0.39, 0.398, 0.402, 0.404, 0.406, 0.41, 0.414];
export const CELL = 62.2;
const LATTICE_MIN = 0.28;

// ---------------------------------------------------------------- basic image ops

export interface Gray {
  w: number;
  h: number;
  v: Float32Array;
}

export function toGray(img: RGBA): Gray {
  const { width: w, height: h, data } = img;
  const v = new Float32Array(w * h);
  for (let i = 0, j = 0; i < v.length; i++, j += 4)
    v[i] = Math.round(0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2]);
  return { w, h, v };
}

/** Area-averaging resize of an interleaved image with `ch` channels. */
function resizeArea(src: ArrayLike<number>, w: number, h: number, ch: number, nw: number, nh: number): Float32Array {
  const out = new Float32Array(nw * nh * ch);
  const sx = w / nw, sy = h / nh;
  const xs: { i0: number; ws: number[] }[] = [];
  for (let x = 0; x < nw; x++) {
    const a = x * sx, b = a + sx;
    const i0 = Math.floor(a), i1 = Math.min(w, Math.ceil(b));
    const ws: number[] = [];
    for (let i = i0; i < i1; i++) ws.push(Math.max(0, Math.min(i + 1, b) - Math.max(i, a)));
    xs.push({ i0, ws });
  }
  const acc = new Float64Array(ch);
  for (let y = 0; y < nh; y++) {
    const a = y * sy, b = a + sy;
    const j0 = Math.floor(a), j1 = Math.min(h, Math.ceil(b));
    for (let x = 0; x < nw; x++) {
      const { i0, ws } = xs[x];
      acc.fill(0);
      let tot = 0;
      for (let j = j0; j < j1; j++) {
        const wy = Math.max(0, Math.min(j + 1, b) - Math.max(j, a));
        if (wy <= 0) continue;
        let p = (j * w + i0) * ch;
        for (let k = 0; k < ws.length; k++, p += ch) {
          const wt = ws[k] * wy;
          for (let c = 0; c < ch; c++) acc[c] += src[p + c] * wt;
          tot += wt;
        }
      }
      const o = (y * nw + x) * ch;
      for (let c = 0; c < ch; c++) out[o + c] = tot > 0 ? acc[c] / tot : 0;
    }
  }
  return out;
}

/** Bilinear resize (used when enlarging). */
function resizeLinear(src: ArrayLike<number>, w: number, h: number, ch: number, nw: number, nh: number): Float32Array {
  const out = new Float32Array(nw * nh * ch);
  for (let y = 0; y < nh; y++) {
    const fy = Math.max(0, Math.min(h - 1, (y + 0.5) * (h / nh) - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), dy = fy - y0;
    for (let x = 0; x < nw; x++) {
      const fx = Math.max(0, Math.min(w - 1, (x + 0.5) * (w / nw) - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), dx = fx - x0;
      for (let c = 0; c < ch; c++) {
        const a = src[(y0 * w + x0) * ch + c], b = src[(y0 * w + x1) * ch + c];
        const d = src[(y1 * w + x0) * ch + c], e = src[(y1 * w + x1) * ch + c];
        out[(y * nw + x) * ch + c] = (a * (1 - dx) + b * dx) * (1 - dy) + (d * (1 - dx) + e * dx) * dy;
      }
    }
  }
  return out;
}

function sobel(g: Gray) {
  const { w, h, v } = g;
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  const at = (x: number, y: number) => v[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const a = at(x - 1, y - 1), b = at(x, y - 1), c = at(x + 1, y - 1);
      const d = at(x - 1, y), f = at(x + 1, y);
      const p = at(x - 1, y + 1), q = at(x, y + 1), r = at(x + 1, y + 1);
      gx[y * w + x] = c + 2 * f + r - (a + 2 * d + p);
      gy[y * w + x] = p + 2 * q + r - (a + 2 * b + c);
    }
  return { gx, gy };
}

/** Canny edge detector (L1 gradient, like OpenCV's default). */
function canny(g: Gray, lo: number, hi: number, grads = sobel(g)) {
  const { w, h } = g;
  const { gx, gy } = grads;
  const mag = new Float32Array(w * h);
  for (let i = 0; i < mag.length; i++) mag[i] = Math.abs(gx[i]) + Math.abs(gy[i]);
  const state = new Uint8Array(w * h); // 0 none, 1 weak, 2 strong
  const TAN22 = 0.41421356;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, m = mag[i];
      if (m <= lo) continue;
      const ax = Math.abs(gx[i]), ay = Math.abs(gy[i]);
      let n1: number, n2: number;
      if (ay <= ax * TAN22) { n1 = mag[i - 1]; n2 = mag[i + 1]; }
      else if (ay >= ax / TAN22) { n1 = mag[i - w]; n2 = mag[i + w]; }
      else if ((gx[i] > 0) === (gy[i] > 0)) { n1 = mag[i - w - 1]; n2 = mag[i + w + 1]; }
      else { n1 = mag[i - w + 1]; n2 = mag[i + w - 1]; }
      if (m > n1 && m >= n2) state[i] = m > hi ? 2 : 1;
    }
  const out = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let i = 0; i < state.length; i++) if (state[i] === 2) { out[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w, y = (i / w) | 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (state[j] === 1 && !out[j]) { out[j] = 1; stack.push(j); }
      }
  }
  return out;
}

function crop(g: Gray, x1: number, y1: number, x2: number, y2: number): Gray {
  const w = x2 - x1, h = y2 - y1, v = new Float32Array(w * h);
  for (let y = 0; y < h; y++) v.set(g.v.subarray((y1 + y) * g.w + x1, (y1 + y) * g.w + x2), y * w);
  return { w, h, v };
}

// ---------------------------------------------------------------- grid search

export interface Maps { w: number; h: number; ev: Uint8Array; eh: Uint8Array }

export function latticeMaps(g: Gray): Maps {
  const grads = sobel(g);
  const edges = canny(g, 12, 32, grads);
  const W = g.w >> 1, H = g.h >> 1;
  const ev = new Uint8Array(W * H), eh = new Uint8Array(W * H);
  for (let y = 0; y < H * 2; y++)
    for (let x = 0; x < W * 2; x++) {
      const i = y * g.w + x;
      if (!edges[i]) continue;
      const o = (y >> 1) * W + (x >> 1);
      if (Math.abs(grads.gx[i]) > Math.abs(grads.gy[i])) ev[o] = 1; else eh[o] = 1;
    }
  return { w: W, h: H, ev, eh };
}

function subMaps(m: Maps, x1: number, y1: number, x2: number, y2: number): Maps {
  const w = x2 - x1, h = y2 - y1;
  const ev = new Uint8Array(w * h), eh = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    ev.set(m.ev.subarray((y1 + y) * m.w + x1, (y1 + y) * m.w + x2), y * w);
    eh.set(m.eh.subarray((y1 + y) * m.w + x1, (y1 + y) * m.w + x2), y * w);
  }
  return { w, h, ev, eh };
}

/** Grid score of a cols x rows lattice whose top-left corner is at each pixel of the half-size maps. */
const dilated = new WeakMap<Maps, { dv: Float32Array; dh: Float32Array }>();
function dilate(m: Maps, tol = 2) {
  let d = dilated.get(m);
  if (d) return d;
  const { w, h } = m;
  // dilate vertical edges horizontally, horizontal edges vertically
  const dv = new Float32Array(w * h), dh = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let k = Math.max(0, x - tol); k <= Math.min(w - 1, x + tol) && !a; k++) a = m.ev[y * w + k];
      dv[y * w + x] = a;
      let b = 0;
      for (let k = Math.max(0, y - tol); k <= Math.min(h - 1, y + tol) && !b; k++) b = m.eh[k * w + x];
      dh[y * w + x] = b;
    }
  d = { dv, dh };
  dilated.set(m, d);
  return d;
}

function latticeScores(m: Maps, scale: number, rows: number, cols = 6, stride = 1): Float32Array {
  const { w, h } = m;
  const pitch = (CELL * scale) / 2;
  const { dv, dh } = dilate(m);
  const tall = Math.max(3, Math.round(rows * pitch)), wide = Math.max(3, Math.round(cols * pitch));
  // normalized box filters with constant border, centred anchor
  const vbox = new Float32Array(w * h), hbox = new Float32Array(w * h);
  const at = tall >> 1, aw = wide >> 1;
  for (let x = 0; x < w; x++) {
    let s = 0;
    const col = (y: number) => (y >= 0 && y < h ? dv[y * w + x] : 0);
    for (let y = -at; y < -at + tall; y++) s += col(y);
    for (let y = 0; y < h; y++) {
      vbox[y * w + x] = s / tall;
      s += col(y - at + tall) - col(y - at);
    }
  }
  for (let y = 0; y < h; y++) {
    let s = 0;
    const row = (x: number) => (x >= 0 && x < w ? dh[y * w + x] : 0);
    for (let x = -aw; x < -aw + wide; x++) s += row(x);
    for (let x = 0; x < w; x++) {
      hbox[y * w + x] = s / wide;
      s += row(x - aw + wide) - row(x - aw);
    }
  }
  const cy = Math.round((rows * pitch) / 2), cx = Math.round((cols * pitch) / 2);
  const get = (a: Float32Array, x: number, y: number) => (x < w && y < h ? a[y * w + x] : 0);
  const onV = Array.from({ length: cols + 1 }, (_, k) => Math.round(k * pitch));
  const offV = Array.from({ length: cols }, (_, k) => Math.round((k + 0.5) * pitch));
  const onH = Array.from({ length: rows + 1 }, (_, j) => Math.round(j * pitch));
  const offH = Array.from({ length: rows }, (_, j) => Math.round((j + 0.5) * pitch));
  const out = new Float32Array(w * h).fill(stride > 1 ? -1 : 0);
  for (let y = 0; y < h; y += stride)
    for (let x = 0; x < w; x += stride) {
      let a = 0, b = 0, c = 0, d = 0;
      for (const k of onV) a += get(vbox, x + k, y + cy);
      for (const k of offV) b += get(vbox, x + k, y + cy);
      for (const j of onH) c += get(hbox, x + cx, y + j);
      for (const j of offH) d += get(hbox, x + cx, y + j);
      out[y * w + x] = Math.min(a / onV.length - b / offV.length, c / onH.length - d / offH.length);
    }
  return out;
}

function argmax(a: Float32Array) {
  let bi = 0;
  for (let i = 1; i < a.length; i++) if (a[i] > a[bi]) bi = i;
  return bi;
}

export function latticeAt(m: Maps, scale: number, rows: number, win: number[]): [number, [number, number] | null] {
  const pitch = (CELL * scale) / 2;
  const width = Math.round(6 * pitch), height = Math.round(rows * pitch);
  const [wx1, wy1, wx2, wy2] = win.map((v) => Math.max(0, Math.trunc(v)));
  const pad = Math.trunc(pitch) + 4;
  const x1 = Math.max(0, wx1 - pad), y1 = Math.max(0, wy1 - pad);
  const x2 = Math.min(m.w, wx2 + width + pad), y2 = Math.min(m.h, wy2 + height + pad);
  if (x2 - x1 <= width || y2 - y1 <= height) return [-1, null];
  const sub = subMaps(m, x1, y1, x2, y2);
  const s = latticeScores(sub, scale, rows);
  let best = -Infinity, pos: [number, number] | null = null;
  for (let y = wy1 - y1; y <= wy2 - y1; y++)
    for (let x = wx1 - x1; x <= wx2 - x1; x++) {
      if (x < 0 || y < 0 || x >= sub.w || y >= sub.h) continue;
      const v = s[y * sub.w + x];
      if (v > best) { best = v; pos = [wx1 + (x - (wx1 - x1)), wy1 + (y - (wy1 - y1))]; }
    }
  return pos ? [best, pos] : [-1, null];
}

function profile(g: Gray, edges: Uint8Array, grads: ReturnType<typeof sobel>, vertical: boolean) {
  // mean over rows (vertical edges per column) or over columns (horizontal edges per row)
  const { w, h } = g;
  const out = new Float64Array(vertical ? w : h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!edges[i]) continue;
      const ax = Math.abs(grads.gx[i]), ay = Math.abs(grads.gy[i]);
      if (vertical && ax > ay) out[x]++;
      if (!vertical && ay >= ax) out[y]++;
    }
  for (let i = 0; i < out.length; i++) out[i] /= vertical ? h : w;
  return out;
}

function smooth(a: ArrayLike<number>, k: number) {
  const out = new Float64Array(a.length), r = k >> 1;
  for (let i = 0; i < a.length; i++) {
    let s = 0;
    for (let j = i - r; j <= i + r; j++) if (j >= 0 && j < a.length) s += a[j];
    out[i] = s / k;
  }
  return out;
}

function interp(a: ArrayLike<number>, x: number) {
  if (x <= 0) return a[0];
  if (x >= a.length - 1) return a[a.length - 1];
  const i = Math.floor(x), f = x - i;
  return a[i] * (1 - f) + a[i + 1] * f;
}

function fitLattice(g: Gray, x0: number, y0: number, scale: number, rows: number, cols = 6): [number, number, number] | null {
  const pitch0 = CELL * scale;
  const margin = Math.trunc(pitch0 * 0.25) + 6;
  const x1 = Math.max(0, Math.trunc(x0 - margin)), y1 = Math.max(0, Math.trunc(y0 - margin));
  const x2 = Math.min(g.w, Math.trunc(x0 + cols * pitch0 * 1.04 + margin));
  const y2 = Math.min(g.h, Math.trunc(y0 + rows * pitch0 * 1.04 + margin));
  if (y2 - y1 < 50 || x2 - x1 < 50) return null;
  const part = crop(g, x1, y1, x2, y2);
  const grads = sobel(part);
  const edges = canny(part, 12, 32, grads);
  const vx = smooth(profile(part, edges, grads, true), 3);
  const hy = smooth(profile(part, edges, grads, false), 3);
  let best: [number, number, number, number] | null = null;
  for (let pitch = pitch0 * 0.985; pitch < pitch0 * 1.015; pitch += 0.02) {
    let ba = -1, bo = 0, bb = -1, bp = 0;
    for (let off = -margin + 2; off < margin - 2; off += 0.25) {
      let a = 0, b = 0;
      for (let k = 0; k <= cols; k++) a += interp(vx, x0 - x1 + off + k * pitch);
      for (let k = 0; k <= rows; k++) b += interp(hy, y0 - y1 + off + k * pitch);
      a /= cols + 1; b /= rows + 1;
      if (a > ba) { ba = a; bo = off; }
      if (b > bb) { bb = b; bp = off; }
    }
    const value = ba + bb;
    if (!best || value > best[0]) best = [value, x0 + bo, y0 + bp, pitch];
  }
  if (!best || best[0] < 0.3) return null;
  const s = best[3] / 62;
  return [best[1] + s * 0.5, best[2] + s * 0.5, s];
}

export type Box = [number, number, number, number];

export class GridFinder {
  last: { w: number; h: number; scale: number; x: number; y: number } | null = null;

  findInventory(g: Gray, maps: Maps): [Box, number] | null {
    if (this.last && this.last.w === g.w && this.last.h === g.h) {
      const { scale, x, y } = this.last;
      const [score, pos] = latticeAt(maps, scale, 9, [x - 3, y - 3, x + 3, y + 3]);
      if (score >= LATTICE_MIN && pos) return this.refine(g, pos, scale);
    }
    const unit = g.h / 1080;
    const lo = Math.max(0.45, unit * 0.6), hi = Math.min(3.2, unit * 1.75);
    const tops: [number, number][] = [];
    for (let s = lo; s <= hi + 0.001; s += 0.06) {
      const scale = Math.round(s * 1000) / 1000;
      const sc = latticeScores(maps, scale, 9, 6, 2);
      tops.push([sc[argmax(sc)], scale]);
    }
    tops.sort((a, b) => b[0] - a[0]);
    const tried = new Set<number>();
    let best: { top: number; scale: number; scores: Float32Array } | null = null;
    for (const [, c] of tops.slice(0, 2))
      for (let s = c - 0.04; s <= c + 0.041; s += 0.02) {
        const scale = Math.round(s * 1000) / 1000;
        if (scale < lo - 0.001 || scale > hi + 0.001 || tried.has(scale)) continue;
        tried.add(scale);
        const scores = latticeScores(maps, scale, 9, 6, 2);
        const top = scores[argmax(scores)];
        if (!best || top > best.top) best = { top, scale, scores };
      }
    if (!best || best.top < LATTICE_MIN) return null;
    const { scale, scores, top } = best;
    const pitch = (CELL * scale) / 2;
    const work = scores.slice();
    const peaks: [number, number, number][] = [];
    for (let n = 0; n < 4; n++) {
      const i = argmax(work);
      const value = work[i];
      if (value < Math.max(LATTICE_MIN, top * 0.7)) break;
      const x = i % maps.w, y = (i / maps.w) | 0;
      peaks.push([x, y, value]);
      const rx = Math.trunc(5.5 * pitch), ry = Math.trunc(4 * pitch);
      for (let yy = Math.max(0, y - ry); yy < Math.min(maps.h, y + ry); yy++)
        for (let xx = Math.max(0, x - rx); xx < Math.min(maps.w, x + rx); xx++) work[yy * maps.w + xx] = -1;
    }
    const [px, py] = peaks.reduce((a, b) => (b[0] > a[0] ? b : a));
    const [, exact] = latticeAt(maps, scale, 9, [px - 2, py - 2, px + 2, py + 2]);
    const [x, y] = exact ?? [px, py];
    this.last = { w: g.w, h: g.h, scale, x, y };
    return this.refine(g, [x, y], scale);
  }

  refine(g: Gray, pos: [number, number], scale: number): [Box, number] | null {
    let x = pos[0] * 2, y = pos[1] * 2;
    const fitted = fitLattice(g, x, y, scale, 9);
    if (fitted) [x, y, scale] = fitted;
    const box: Box = [Math.round(x), Math.round(y), Math.min(g.w, Math.round(x + 6 * CELL * scale)), Math.min(g.h, Math.round(y + 9 * CELL * scale))];
    if (box[2] - box[0] < 150 || box[3] - box[1] < 200) return null;
    return [box, scale];
  }

  findContainer(img: RGBA, g: Gray, maps: Maps, bag: [Box, number]): [Box, number, boolean] | null {
    const [[bx, by, , bb], scale] = bag;
    const pitch = CELL * scale;
    const cx = Math.round(bx - 415 * scale);
    if (cx < 0) return null;
    let near = [Math.round((cx - 0.3 * pitch) / 2), Math.round((by - 0.3 * pitch) / 2), Math.round((cx + 0.3 * pitch) / 2), Math.round((by + 0.3 * pitch) / 2)];
    const [storage, storagePos] = latticeAt(maps, scale, 9, near);
    near = [near[0], Math.round((by + 0.7 * pitch) / 2), near[2], Math.round((by + 1.3 * pitch) / 2)];
    const [trunk, trunkPos] = latticeAt(maps, scale, 8, near);
    const limeShare = (x1: number, y1: number, x2: number, y2: number) => {
      let n = 0, t = 0;
      for (let y = Math.max(0, y1); y < Math.min(img.height, y2); y++)
        for (let x = Math.max(0, x1); x < Math.min(img.width, x2); x++) {
          const i = (y * img.width + x) * 4, G = img.data[i + 1], B = img.data[i + 2];
          if (G - B > 60 && G > 120) n++;
          t++;
        }
      return t ? n / t : 0;
    };
    const tab = [Math.round(by + 11 * scale), Math.round(by + 40 * scale), Math.max(0, Math.round(cx + 3 * scale)), Math.round(cx + 70 * scale)];
    const tabArea = (tab[1] - tab[0]) * (tab[3] - tab[2]);
    if (tabArea > 0 && limeShare(tab[2], tab[0], tab[3], tab[1]) >= 0.35) {
      if (trunk < LATTICE_MIN * 0.8 || !trunkPos) return null;
      const x = trunkPos[0] * 2, y = Math.round(by + pitch);
      return [[x, y, Math.min(img.width, Math.round(x + 6 * pitch)), Math.min(img.height, Math.round(y + 8 * pitch))], scale, true];
    }
    if (limeShare(Math.max(0, cx), by, Math.round(cx + 6 * pitch), Math.round(by + 0.8 * pitch)) >= 0.06) return null;
    if (tabArea > 0) {
      let bright = 0, t = 0;
      for (let y = tab[0]; y < tab[1]; y++)
        for (let x = tab[2]; x < tab[3]; x++) {
          if (x >= g.w || y >= g.h) continue;
          if (g.v[y * g.w + x] > 140) bright++;
          t++;
        }
      if (t && bright / t >= 0.5) return null;
    }
    if (storage < LATTICE_MIN || !storagePos) return null;
    const x = storagePos[0] * 2;
    return [[x, by, Math.min(img.width, Math.round(x + 6 * pitch)), bb], scale, false];
  }
}

// ---------------------------------------------------------------- templates

interface Variant {
  w: number;
  h: number;
  gray: Float32Array;
  rgb: Float32Array;
  mask: Uint8Array;
}

interface Prepared {
  w: number;
  h: number;
  idx: Int32Array; // offsets (y*imageWidth + x are computed later); stored as dx,dy pairs
  dx: Int16Array;
  dy: Int16Array;
  t: Float32Array; // centred template values at mask pixels
  energy: number;
  n: number;
}

export interface Template {
  id: string;
  variants: Variant[];
  coarse: Prepared[];
  maxW: number;
  maxH: number;
}

function makeVariants(icon: RGBA): Variant[] {
  const out: Variant[] = [];
  for (const s of SCALES) {
    const w = Math.max(1, Math.round(icon.width * s)), h = Math.max(1, Math.round(icon.height * s));
    const r = resizeArea(icon.data, icon.width, icon.height, 4, w, h);
    const mask = new Uint8Array(w * h), gray = new Float32Array(w * h), rgb = new Float32Array(w * h * 3);
    let n = 0;
    for (let i = 0; i < w * h; i++) {
      if (r[i * 4 + 3] > 220) { mask[i] = 1; n++; }
      rgb[i * 3] = r[i * 4]; rgb[i * 3 + 1] = r[i * 4 + 1]; rgb[i * 3 + 2] = r[i * 4 + 2];
      gray[i] = Math.round(0.299 * r[i * 4] + 0.587 * r[i * 4 + 1] + 0.114 * r[i * 4 + 2]);
    }
    if (n < 30) continue;
    out.push({ w, h, gray, rgb, mask });
  }
  return out;
}

function prepare(gray: Float32Array, mask: Uint8Array, w: number, h: number): Prepared {
  let n = 0, sum = 0;
  for (let i = 0; i < w * h; i++) if (mask[i]) { n++; sum += gray[i]; }
  const mean = sum / n;
  const dx = new Int16Array(n), dy = new Int16Array(n), t = new Float32Array(n);
  let k = 0, energy = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        dx[k] = x; dy[k] = y; t[k] = gray[y * w + x] - mean; energy += t[k] * t[k]; k++;
      }
  return { w, h, idx: new Int32Array(0), dx, dy, t, energy, n };
}

export function buildTemplate(id: string, icon: RGBA): Template | null {
  const variants = makeVariants(icon);
  if (variants.length < 5) return null;
  const base = variants[Math.min(4, variants.length - 1)];
  let filled = 0;
  for (const m of base.mask) filled += m;
  const sparse = filled / base.mask.length < 0.55 || Math.min(base.w, base.h) < 20;
  const picks = sparse ? [0, 4, variants.length - 1] : [4];
  const coarse = picks.map((i) => {
    const v = variants[Math.min(i, variants.length - 1)];
    const w = Math.max(1, Math.round(v.w * 0.5)), h = Math.max(1, Math.round(v.h * 0.5));
    const gray = resizeArea(v.gray, v.w, v.h, 1, w, h);
    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        mask[y * w + x] = v.mask[Math.min(v.h - 1, Math.floor(y * 2)) * v.w + Math.min(v.w - 1, Math.floor(x * 2))];
    return prepare(gray, mask, w, h);
  });
  return {
    id,
    variants,
    coarse,
    maxW: Math.max(...variants.map((v) => v.w)),
    maxH: Math.max(...variants.map((v) => v.h)),
  };
}

// ---------------------------------------------------------------- matching

/** Masked TM_CCOEFF_NORMED of a prepared template at one position. */
function nccAt(img: Float32Array, iw: number, x: number, y: number, p: Prepared): number {
  let s1 = 0, s2 = 0, num = 0;
  const { dx, dy, t, n } = p;
  for (let k = 0; k < n; k++) {
    const v = img[(y + dy[k]) * iw + x + dx[k]];
    s1 += v; s2 += v * v; num += t[k] * v;
  }
  const variance = s2 - (s1 * s1) / n;
  if (variance < 0.5) return -1;
  return num / Math.sqrt(variance * p.energy);
}

function colorCorrelation(region: Float32Array, rw: number, x: number, y: number, v: Variant): number {
  let n = 0;
  const ma = [0, 0, 0], mb = [0, 0, 0];
  for (let j = 0; j < v.h; j++)
    for (let i = 0; i < v.w; i++) {
      if (!v.mask[j * v.w + i]) continue;
      const a = ((y + j) * rw + x + i) * 3, b = (j * v.w + i) * 3;
      for (let c = 0; c < 3; c++) { ma[c] += region[a + c]; mb[c] += v.rgb[b + c]; }
      n++;
    }
  for (let c = 0; c < 3; c++) { ma[c] /= n; mb[c] /= n; }
  let ab = 0, aa = 0, bb = 0;
  for (let j = 0; j < v.h; j++)
    for (let i = 0; i < v.w; i++) {
      if (!v.mask[j * v.w + i]) continue;
      const a = ((y + j) * rw + x + i) * 3, b = (j * v.w + i) * 3;
      for (let c = 0; c < 3; c++) {
        const p = region[a + c] - ma[c], q = v.rgb[b + c] - mb[c];
        ab += p * q; aa += p * p; bb += q * q;
      }
    }
  const d = Math.sqrt(aa) * Math.sqrt(bb);
  return d > 1e-5 ? ab / d : 0;
}

/** Best precise match of a variant inside a window; returns [score, x, y]. */
function bestIn(gray: Float32Array, gw: number, gh: number, v: Variant, prep: Prepared, sx: number, sy: number, ex: number, ey: number): [number, number, number] {
  let best = -2, bx = 0, by = 0;
  for (let y = sy; y <= Math.min(ey, gh - v.h); y++)
    for (let x = sx; x <= Math.min(ex, gw - v.w); x++) {
      const s = nccAt(gray, gw, x, y, prep);
      if (s > best) { best = s; bx = x; by = y; }
    }
  return [best, bx, by];
}

const preparedCache = new WeakMap<Variant, Prepared>();
function prepVariant(v: Variant) {
  let p = preparedCache.get(v);
  if (!p) { p = prepare(v.gray, v.mask, v.w, v.h); preparedCache.set(v, p); }
  return p;
}

function overlap(a: Box, b: Box) {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[2], b[2]), y2 = Math.min(a[3], b[3]);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const area = Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]));
  return inter / Math.max(1, area);
}

export interface Candidate { score: number; id: string; rect: Box }

export interface Region {
  w: number;
  h: number;
  rgb: Float32Array;
  gray: Float32Array;
  coarse: Float32Array;
  cw: number;
  ch: number;
}

export function makeRegion(img: RGBA, box: Box, scale: number): Region {
  const [x1, y1, x2, y2] = box;
  const bw = x2 - x1, bh = y2 - y1;
  const src = new Float32Array(bw * bh * 3);
  for (let y = 0; y < bh; y++)
    for (let x = 0; x < bw; x++) {
      const i = ((y1 + y) * img.width + x1 + x) * 4, o = (y * bw + x) * 3;
      src[o] = img.data[i]; src[o + 1] = img.data[i + 1]; src[o + 2] = img.data[i + 2];
    }
  const w = Math.round(bw / scale), h = Math.round(bh / scale);
  const rgb = scale > 1 ? resizeArea(src, bw, bh, 3, w, h) : resizeLinear(src, bw, bh, 3, w, h);
  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) gray[i] = Math.round(0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]);
  const cw = Math.round(w * 0.5), ch = Math.round(h * 0.5);
  const coarse = resizeArea(gray, w, h, 1, cw, ch);
  let mean = 0;
  for (const v of coarse) mean += v;
  mean /= coarse.length;
  for (let i = 0; i < coarse.length; i++) coarse[i] -= mean;
  return { w, h, rgb, gray, coarse, cw, ch };
}

function itemCandidates(t: Template, r: Region): Candidate[] {
  const scores = new Float32Array(r.cw * r.ch).fill(-1);
  for (const p of t.coarse) {
    if (p.h >= r.ch || p.w >= r.cw) continue;
    const maxX = r.cw - p.w, maxY = r.ch - p.h;
    const seen = new Uint8Array(r.cw * r.ch);
    const visit = (x: number, y: number) => {
      const i = y * r.cw + x;
      if (seen[i]) return -2;
      seen[i] = 1;
      const s = nccAt(r.coarse, r.cw, x, y, p);
      if (s > scores[i]) scores[i] = s;
      return s;
    };
    for (let y = 0; y <= maxY; y += 2)
      for (let x = 0; x <= maxX; x += 2) {
        if (visit(x, y) < 0.45) continue;
        for (let j = Math.max(0, y - 1); j <= Math.min(maxY, y + 1); j++)
          for (let i = Math.max(0, x - 1); i <= Math.min(maxX, x + 1); i++) visit(i, j);
      }
  }
  // local maxima (7x7) above .58
  const peaks: [number, number, number][] = [];
  for (let y = 0; y < r.ch; y++)
    for (let x = 0; x < r.cw; x++) {
      const s = scores[y * r.cw + x];
      if (s < 0.58) continue;
      let isMax = true;
      for (let j = Math.max(0, y - 3); j <= Math.min(r.ch - 1, y + 3) && isMax; j++)
        for (let i = Math.max(0, x - 3); i <= Math.min(r.cw - 1, x + 3); i++)
          if (scores[j * r.cw + i] > s + 1e-6) { isMax = false; break; }
      if (isMax) peaks.push([s, x, y]);
    }
  peaks.sort((a, b) => b[0] - a[0]);
  const out: Candidate[] = [];
  for (const [, cx, cy] of peaks.slice(0, 80)) {
    const x = cx * 2, y = cy * 2;
    const sx = Math.max(0, x - 5), sy = Math.max(0, y - 5);
    const ex = Math.min(r.w, x + t.maxW + 6), ey = Math.min(r.h, y + t.maxH + 6);
    for (const v of t.variants) {
      if (v.h > ey - sy || v.w > ex - sx) continue;
      const [score, px, py] = bestIn(r.gray, r.w, r.h, v, prepVariant(v), sx, sy, ex - v.w, ey - v.h);
      if (score < 0.86) continue;
      const color = colorCorrelation(r.rgb, r.w, px, py, v);
      if (color >= 0.82) out.push({ score: Math.min(score, color), id: t.id, rect: [px, py, px + v.w, py + v.h] });
    }
  }
  return out;
}

const fitted = new WeakMap<Template, Variant[]>();
/** The icon at its normal size, or shrunk to one cell if it is bigger than that. */
function cellVariants(t: Template): Variant[] {
  let out = fitted.get(t);
  if (out) return out;
  const base = t.variants[t.variants.length - 1];
  const big = Math.max(base.w, base.h);
  if (big <= CELL * 0.97) out = t.variants.filter((_, i) => i % 2 === 0);
  else
    out = [0.82, 0.86, 0.9, 0.94].map((f) => {
      const k = (CELL * f) / big;
      const w = Math.max(1, Math.round(base.w * k)), h = Math.max(1, Math.round(base.h * k));
      const m = resizeArea(base.mask, base.w, base.h, 1, w, h);
      return {
        w,
        h,
        gray: resizeArea(base.gray, base.w, base.h, 1, w, h),
        rgb: resizeArea(base.rgb, base.w, base.h, 3, w, h),
        mask: Uint8Array.from(m, (v) => (v > 0.8 ? 1 : 0)),
      };
    });
  fitted.set(t, out);
  return out;
}

/** How well an icon matches one inventory cell (region pixels x1 y1 x2 y2), 0 to 1. */
export function matchInCell(t: Template, r: Region, [x1, y1, x2, y2]: Box): number {
  let top = 0;
  for (const v of cellVariants(t)) {
    if (v.w > x2 - x1 || v.h > y2 - y1) continue;
    const p = prepVariant(v);
    let best = 0, bx = 0, by = 0;
    for (let y = y1; y <= y2 - v.h; y += 2)
      for (let x = x1; x <= x2 - v.w; x += 2) {
        const s = nccAt(r.gray, r.w, x, y, p);
        if (s > best) { best = s; bx = x; by = y; }
      }
    if (best < 0.5) continue;
    const [score, px, py] = bestIn(r.gray, r.w, r.h, v, p, Math.max(x1, bx - 1), Math.max(y1, by - 1), Math.min(x2 - v.w, bx + 1), Math.min(y2 - v.h, by + 1));
    if (score > top) top = Math.min(score, colorCorrelation(r.rgb, r.w, px, py, v));
  }
  return top;
}

const family = (id: string) => id.slice(0, id.lastIndexOf("_"));

export interface ZoneInfo { key: "bag" | "trunk"; label: string; box: Box; scale: number }

export function regionCandidates(img: RGBA, z: ZoneInfo, items: Template[]): Candidate[] {
  const r = makeRegion(img, z.box, z.scale);
  const out: Candidate[] = [];
  for (const t of items) out.push(...itemCandidates(t, r));
  return out;
}

export function selectDetections(img: RGBA, z: ZoneInfo, candidates: Candidate[], distractors: Template[]): Detection[] {
  const { box, scale, key: zone } = z;
  const r = makeRegion(img, box, scale);
  candidates = [...candidates].sort((a, b) => b.score - a.score);
  const used: Box[] = [];
  const out: Detection[] = [];
  for (const c of candidates) {
    if (used.some((u) => overlap(c.rect, u) > 0.35)) continue;
    used.push(c.rect);
    let ambiguous = candidates.some((o) => o.id !== c.id && c.score - o.score < 0.025 && overlap(c.rect, o.rect) > 0.5);
    if (!ambiguous) {
      const xa = Math.max(0, c.rect[0] - 4), ya = Math.max(0, c.rect[1] - 4);
      const xb = Math.min(r.w, c.rect[2] + 4), yb = Math.min(r.h, c.rect[3] + 4);
      for (const d of distractors) {
        if (ambiguous) break;
        if (family(d.id) !== family(c.id)) continue;
        for (const v of d.variants) {
          if (v.h > yb - ya || v.w > xb - xa) continue;
          const [value, px, py] = bestIn(r.gray, r.w, r.h, v, prepVariant(v), xa, ya, xb - v.w, yb - v.h);
          if (value >= c.score - 0.025 && colorCorrelation(r.rgb, r.w, px, py, v) >= c.score - 0.025) {
            ambiguous = true;
            break;
          }
        }
      }
    }
    if (ambiguous) continue;
    out.push({
      id: c.id,
      zone,
      score: c.score,
      box: [
        Math.round(box[0] + c.rect[0] * scale),
        Math.round(box[1] + c.rect[1] * scale),
        Math.round(box[0] + c.rect[2] * scale),
        Math.round(box[1] + c.rect[3] * scale),
      ],
    });
  }
  out.sort((a, b) => Math.floor(a.box[1] / 35) - Math.floor(b.box[1] / 35) || a.box[0] - b.box[0]);
  return out;
}

export function findZones(img: RGBA, grid: GridFinder, g = toGray(img), maps = latticeMaps(g)): ZoneInfo[] {
  const bag = grid.findInventory(g, maps);
  if (!bag) return [];
  const zones: ZoneInfo[] = [{ key: "bag", label: "Bag", box: bag[0], scale: bag[1] }];
  const c = grid.findContainer(img, g, maps, bag);
  if (c) zones.push({ key: "trunk", label: c[2] ? "Car trunk" : "Storage", box: c[0], scale: c[1] });
  return zones;
}

/** Fills in each detection's stack count from the number printed on its slot. */
export function countStacks(img: RGBA, zones: ZoneInfo[], detections: Detection[], digits: DigitTemplates) {
  for (const d of detections) {
    const z = zones.find((x) => x.key === d.zone);
    d.count = z ? readStack(img, z.box, z.scale, d.box, digits) : 1;
  }
}

export class Detector {
  grid = new GridFinder();
  items: Template[];
  distractors: Template[];
  constructor(items: Template[], distractors: Template[]) {
    this.items = items;
    this.distractors = distractors;
  }

  digits: DigitTemplates | null = null;

  analyze(img: RGBA): Result {
    const t0 = performance.now();
    const zones = findZones(img, this.grid);
    const detections: Detection[] = [];
    for (const z of zones) detections.push(...selectDetections(img, z, regionCandidates(img, z, this.items), this.distractors));
    if (this.digits) countStacks(img, zones, detections, this.digits);
    return { zones: zones.map(({ key, label, box }) => ({ key, label, box })), detections, ms: performance.now() - t0 };
  }
}
