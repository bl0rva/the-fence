// Reads the collection table's own screen: which set is on the open tab, and which
// of its items are already placed.
//
// The table panel sits where a car trunk's would, one row below the top of the bag, but it has
// only three rows of cells, with text and the PACK button underneath. The set's items fill the
// first cells. Each cell is compared with every collection icon, then the sets are compared
// with the cells. Two clear items are enough, so a tick drawn over the others doesn't matter.
import {
  CELL,
  findZones,
  latticeAt,
  latticeMaps,
  makeRegion,
  matchInCell,
  toGray,
  type Box,
  type Gray,
  type GridFinder,
  type Maps,
  type RGBA,
  type Template,
  type ZoneInfo,
} from "./detector";

export interface TableZone {
  box: Box;
  scale: number;
  /** how many tabs the table has, judged from the width of the lit one */
  tabs: number;
  /** cells of the first row with a green tick: that item is already on the table */
  ticks: boolean[];
}

/** cells[i][itemId] = how well that item matches the i-th cell (only good matches are listed) */
export type CellScores = Record<string, number>[];

export interface TableRead {
  set: number;
  /** ids of the items already placed */
  placed: string[];
  tabs: number;
}

const COLS = 6;
const ROWS = 3;
const GOOD = 0.84;

const isLime = (r: number, g: number, b: number) => g > 130 && g - b > 60 && g >= r;

export function findTable(img: RGBA, g: Gray, maps: Maps, bag: [Box, number]): TableZone | null {
  const [[bx, by], scale] = bag;
  const pitch = CELL * scale;
  const x0 = Math.round(bx - 415 * scale);
  const y0 = Math.round(by + pitch);
  if (x0 < 0 || y0 + 6 * pitch > g.h) return null;

  // one lit tab along the strip above the cells
  const ty = Math.round(by + 25 * scale) - 1;
  let from = -1, to = -1, lit = 0;
  for (let x = x0; x < x0 + COLS * pitch; x++) {
    let n = 0;
    for (const dy of [-14, -9, 9, 14]) {
      const i = ((ty + Math.round(dy * scale)) * img.width + x) * 4;
      if (isLime(img.data[i], img.data[i + 1], img.data[i + 2])) n++;
    }
    if (n < 2) continue;
    if (from < 0) from = x;
    to = x;
    lit++;
  }
  const width = to - from;
  if (lit < pitch || lit < width * 0.8 || width > 2.4 * pitch) return null;

  // three rows of cells, and none below them (a trunk has eight rows)
  const near = (row: number) => {
    const cx = x0 / 2, cy = (y0 + row * pitch) / 2, d = 0.15 * pitch;
    return [Math.round(cx - d), Math.round(cy - d), Math.round(cx + d), Math.round(cy + d)];
  };
  const [upper, pos] = latticeAt(maps, scale, ROWS, near(0));
  const [lower] = latticeAt(maps, scale, 2, near(ROWS + 0.5));
  if (!pos || upper < 0.25 || lower > upper * 0.6) return null;

  const x = pos[0] * 2, y = pos[1] * 2;
  const ticks: boolean[] = [];
  for (let c = 0; c < COLS; c++) {
    let n = 0, t = 0;
    for (let yy = Math.round(y + pitch * 0.35); yy < y + pitch * 0.68; yy++)
      for (let xx = Math.round(x + (c + 0.3) * pitch); xx < x + (c + 0.7) * pitch; xx++) {
        const i = (yy * img.width + xx) * 4;
        // brighter and greener than any bottle or jewel
        if (img.data[i + 1] > 200 && img.data[i + 1] - img.data[i + 2] > 110 && img.data[i] > 140) n++;
        t++;
      }
    ticks.push(n / t > 0.1);
  }
  return {
    box: [x, y, Math.min(img.width, Math.round(x + COLS * pitch)), Math.min(img.height, Math.round(y + pitch))],
    scale,
    tabs: Math.round((COLS * pitch) / width),
    ticks,
  };
}

/** The inventories on screen, and the collection table if that is what's open next to the bag. */
export function findScreen(img: RGBA, grid: GridFinder): { zones: ZoneInfo[]; table: TableZone | null } {
  const g = toGray(img);
  const maps = latticeMaps(g);
  const zones = findZones(img, grid, g, maps);
  const bag = zones.find((z) => z.key === "bag");
  const table = bag ? findTable(img, g, maps, [bag.box, bag.scale]) : null;
  // the table's cells show what a set needs, not what you own, so never count them as a trunk
  return { zones: table ? zones.filter((z) => z.key === "bag") : zones, table };
}

/** Compares the table's first row with a share of the item icons. */
export function scoreCells(img: RGBA, zone: TableZone, items: Template[]): CellScores {
  const r = makeRegion(img, zone.box, zone.scale);
  return Array.from({ length: COLS }, (_, c) => {
    const x = Math.round(c * CELL);
    const cell: [number, number, number, number] = [x, 0, Math.min(r.w, Math.round(x + CELL)), r.h];
    const out: Record<string, number> = {};
    for (const t of items) {
      const s = matchInCell(t, r, cell);
      if (s >= 0.7) out[t.id] = s;
    }
    return out;
  });
}

/**
 * Picks the set that explains the cells, or null when it isn't clear. Bottles and other tall
 * icons are shrunk to fit a cell and match less well, so no single cell decides: the whole
 * row has to fit one set and no other.
 */
export function readTable(zone: TableZone, cells: CellScores, sets: { id: number; items: { id: string }[] }[]): TableRead | null {
  const fits: { set: (typeof sets)[number]; mean: number; named: (string | null)[] }[] = [];
  for (const set of sets) {
    const n = set.items.length;
    if (zone.ticks.slice(n).some(Boolean)) continue;
    if (cells.slice(n).some((c) => Object.values(c).some((v) => v >= GOOD))) continue;
    const left = new Set(set.items.map((i) => i.id));
    const named: (string | null)[] = [];
    let sum = 0, found = 0, missed = 0, ticked = 0;
    for (let c = 0; c < n; c++) {
      const top = Math.max(0, ...Object.values(cells[c]));
      let id: string | null = null, score = 0;
      for (const k of left) if ((cells[c][k] ?? 0) > score) { id = k; score = cells[c][k]; }
      if (id && top - score <= 0.05) {
        left.delete(id);
        named.push(id);
        sum += score;
        found++;
      } else {
        named.push(null);
        if (zone.ticks[c]) ticked++;
        else missed++;
      }
    }
    const mean = found ? sum / found : 0;
    // two or more named items with at most one unreadable, or one very clear item and ticks
    if ((found >= 2 && missed <= 1) || (found === 1 && ticked >= 1 && missed === 0 && mean >= GOOD)) fits.push({ set, mean: mean - missed * 0.1, named });
  }
  fits.sort((a, b) => b.mean - a.mean);
  if (!fits.length || (fits[1] && fits[0].mean - fits[1].mean < 0.03)) return null;
  const { set, named } = fits[0];
  const placed = new Set<string>();
  named.forEach((id, i) => id && zone.ticks[i] && placed.add(id));
  // a tick hides some icons: if every cell we couldn't name is ticked, those items are placed too
  if (named.every((id, i) => id || zone.ticks[i])) for (const i of set.items) if (!named.includes(i.id)) placed.add(i.id);
  return { set: set.id, placed: [...placed], tabs: zone.tabs };
}
