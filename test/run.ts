import fs from "node:fs";
import path from "node:path";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import { Detector, buildTemplate, type Template } from "../src/detect/detector";

const root = path.resolve(import.meta.dirname, "..");
const samples = process.argv[2];
const only = process.argv[3];
const catalog = JSON.parse(fs.readFileSync(`${root}/public/data/catalog.json`, "utf8"));
const distract: string[] = JSON.parse(fs.readFileSync(`${root}/public/data/distractors.json`, "utf8"));
const png = (f: string) => { const p = PNG.sync.read(fs.readFileSync(f)); return { width: p.width, height: p.height, data: p.data }; };
let t = performance.now();
const keyIds: string[] = JSON.parse(fs.readFileSync(`${root}/public/data/keys.json`, "utf8")).keys.map((k: any) => k.id);
const items = [...catalog.items.map((i: any) => i.id), ...keyIds].map((id: string) => ({ id })).map((i: any) => buildTemplate(i.id, png(`${root}/public/data/icons/${i.id}.png`))).filter(Boolean) as Template[];
const dis = distract.map((d) => buildTemplate(d, png(`${root}/public/data/distractors/${d}.png`))).filter(Boolean) as Template[];
console.log(`templates ${items.length}+${dis.length} in ${(performance.now() - t) | 0} ms`);
const det = new Detector(items, dis);
const expected = JSON.parse(fs.readFileSync(`${samples}/expected.json`, "utf8"));
let ok = 0;
for (const [name, exp] of Object.entries<any>(expected)) {
  if (only && name !== only) continue;
  const raw = jpeg.decode(fs.readFileSync(`${samples}/${name}`), { useTArray: true, formatAsRGBA: true });
  det.grid.last = null;
  const r = det.analyze({ width: raw.width, height: raw.height, data: raw.data });
  const got = r.detections.map((d) => `${d.id}@${d.zone}`).sort();
  const want = exp.objects.map((o: string[]) => `${o[0]}@${o[1]}`).sort();
  const same = JSON.stringify(got) === JSON.stringify(want);
  if (same) ok++;
  const missing = want.filter((x: string) => { const i = got.indexOf(x); return i < 0; });
  const extra = got.filter((x: string) => !want.includes(x));
  console.log(`${same ? "PASS" : "FAIL"} ${name} ${(r.ms / 1000).toFixed(1)}s zones=${r.zones.map((z) => z.label + JSON.stringify(z.box)).join(" ")} got=${got.length} want=${want.length}` + (same ? "" : ` missing=${missing.join(",")} extra=${extra.join(",")}`));
}
console.log(`${ok}/${Object.keys(expected).length} passed`);
