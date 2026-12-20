import fs from "node:fs"; import jpeg from "jpeg-js"; import { PNG } from "pngjs";
import { buildTemplate, Detector, type Template } from "../src/detect/detector";
const root = new URL("..", import.meta.url).pathname;
const catalog = JSON.parse(fs.readFileSync(`${root}/public/data/catalog.json`, "utf8"));
const keyIds: string[] = JSON.parse(fs.readFileSync(`${root}/public/data/keys.json`, "utf8")).keys.map((k: any) => k.id);
const distract: string[] = JSON.parse(fs.readFileSync(`${root}/public/data/distractors.json`, "utf8"));
const png = (f: string) => { const p = PNG.sync.read(fs.readFileSync(f)); return { width: p.width, height: p.height, data: p.data }; };
const items = [...catalog.items.map((i: any) => i.id), ...keyIds].map((id) => buildTemplate(id, png(`${root}/public/data/icons/${id}.png`))).filter(Boolean) as Template[];
const dis = distract.map((d) => buildTemplate(d, png(`${root}/public/data/distractors/${d}.png`))).filter(Boolean) as Template[];
const det = new Detector(items, dis); det.digits = JSON.parse(fs.readFileSync(`${root}/public/data/digits.json`, "utf8"));
const tally = (f: string) => { det.grid.last = null; const raw = jpeg.decode(fs.readFileSync(f), { useTArray: true, formatAsRGBA: true }); const r = det.analyze({ width: raw.width, height: raw.height, data: raw.data }); const t: Record<string, number> = {}; for (const d of r.detections) t[d.id] = (t[d.id] ?? 0) + (d.count ?? 1); return t; };
const base = tally("/tmp/ref/samples/storage_1440.jpg");
console.log("base", JSON.stringify(base));
for (const v of ["4k", "720p", "ultrawide", "blur", "fade50", "bright", "lowq"]) {
  const t = tally(`/tmp/stress/storage_1440_${v}.jpg`);
  const over = Object.entries(t).filter(([id, n]) => n > (base[id] ?? 0)).map(([id, n]) => `${id}:${n}>${base[id] ?? 0}`);
  const under = Object.entries(base).filter(([id, n]) => (t[id] ?? 0) < n).map(([id, n]) => `${id}:${t[id] ?? 0}<${n}`);
  console.log(v, "OVER", over.join(" ") || "none", "| under", under.join(" ") || "none");
}
