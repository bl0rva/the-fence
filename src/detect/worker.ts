/// <reference lib="webworker" />
// One recognition worker. Each worker holds the templates for a share of the
// collection items; worker 0 also finds the grids and makes the final pick.
import {
  GridFinder,
  buildTemplate,
  countStacks,
  regionCandidates,
  selectDetections,
  type Candidate,
  type RGBA,
  type Template,
  type ZoneInfo,
} from "./detector";
import type { DigitTemplates } from "./stack";
import { findScreen, scoreCells, type TableZone } from "./table";

let items: Template[] = [];
let distractors: Template[] = [];
let digits: DigitTemplates = [];
const grid = new GridFinder();

async function loadIcon(url: string): Promise<RGBA> {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, bmp.width, bmp.height);
  return { width: d.width, height: d.height, data: d.data };
}

type Msg =
  | { type: "init"; base: string; items: string[]; distractors: string[]; digits?: boolean }
  | { type: "zones"; img: RGBA; reset?: boolean }
  | { type: "table"; img: RGBA; table: TableZone }
  | { type: "candidates"; img: RGBA; zones: ZoneInfo[] }
  | { type: "select"; img: RGBA; zones: ZoneInfo[]; candidates: Candidate[][] };

self.onmessage = async (e: MessageEvent<Msg & { id: number }>) => {
  const m = e.data;
  try {
    if (m.type === "init") {
      const build = async (folder: string, id: string) => buildTemplate(id, await loadIcon(`${m.base}data/${folder}/${id}.png`));
      items = (await Promise.all(m.items.map((id) => build("icons", id)))).filter(Boolean) as Template[];
      distractors = (await Promise.all(m.distractors.map((id) => build("distractors", id)))).filter(Boolean) as Template[];
      if (m.digits) digits = await (await fetch(`${m.base}data/digits.json`)).json();
      self.postMessage({ id: m.id, ok: true });
    } else if (m.type === "zones") {
      if (m.reset) grid.last = null;
      self.postMessage({ id: m.id, ...findScreen(m.img, grid) });
    } else if (m.type === "table") {
      self.postMessage({ id: m.id, cells: scoreCells(m.img, m.table, items) });
    } else if (m.type === "candidates") {
      self.postMessage({ id: m.id, candidates: m.zones.map((z) => regionCandidates(m.img, z, items)) });
    } else if (m.type === "select") {
      const detections = m.zones.flatMap((z, i) => selectDetections(m.img, z, m.candidates[i], distractors));
      if (digits.length) countStacks(m.img, m.zones, detections, digits);
      self.postMessage({ id: m.id, detections });
    }
  } catch (err) {
    self.postMessage({ id: m.id, error: String(err) });
  }
};
