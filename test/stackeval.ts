import fs from "node:fs"; import jpeg from "jpeg-js";
import { countStacks, findZones, GridFinder } from "../src/detect/detector";
const digits = JSON.parse(fs.readFileSync("public/data/digits.json", "utf8"));
const dump = JSON.parse(fs.readFileSync("/tmp/stress/dump.json", "utf8"));
const glyphs = JSON.parse(fs.readFileSync("/tmp/stress/glyphs.json", "utf8"));
const L = JSON.parse(fs.readFileSync("/tmp/stress/labels.json", "utf8"));
const truth = new Map<string, number>();
glyphs.forEach((g: any, i: number) => { if (L[i] !== undefined) truth.set(`${g.f}|${g.zone}|${g.r}|${g.c}`, L[i]); });
let right = 0, wrong = 0, unread = 0, singles = 0, falseStack = 0;
for (const [f, v] of Object.entries<any>(dump)) {
  const raw = jpeg.decode(fs.readFileSync(f), { useTArray: true, formatAsRGBA: true });
  const img = { width: raw.width, height: raw.height, data: raw.data };
  const zones = findZones(img, new GridFinder());
  const dets = v.det.map((d: any) => ({ ...d }));
  countStacks(img, zones, dets, digits);
  for (const d of dets) {
    const z = zones.find((x) => x.key === d.zone)!; const p = 62 * z.scale;
    const c = Math.floor((d.box[2] - z.box[0] - 0.12 * p) / p), r = Math.floor((d.box[3] - z.box[1] - 0.12 * p) / p);
    const t = truth.get(`${f}|${d.zone}|${r}|${c}`) ?? 1;
    if (t === 1) { singles++; if (d.count !== 1) { falseStack++; console.log("FALSE", f.split("/").pop(), d.id, d.count); } }
    else if (d.count === t) right++;
    else if (d.count === 1) { unread++; console.log("unread", f.split("/").pop(), d.id, "should be", t); }
    else { wrong++; console.log("WRONG", f.split("/").pop(), d.id, d.count, "should be", t); }
  }
}
console.log({ stacksRead: right, unread, wrong, singles, falseStack });
