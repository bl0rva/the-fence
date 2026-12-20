import fs from "node:fs"; import { PNG } from "pngjs";
import { glyphsAt } from "../src/detect/stack";
const meta = JSON.parse(fs.readFileSync("/tmp/synth/meta.json", "utf8"));
const T: { d: number; v: number[] }[] = [];
let miss = 0;
for (const m of meta) {
  const p0 = PNG.sync.read(fs.readFileSync(m.file)); const img = { width: p0.width, height: p0.height, data: p0.data };
  const p = 62 * m.scale;
  for (const c of m.cells) {
    const g = glyphsAt(img, (c.c + 1) * p, (c.r + 1) * p, m.scale);
    if (g.length !== 1) { miss++; continue; }
    T.push({ d: c.d, v: Array.from(g[0].v).map((x) => +x.toFixed(3)) });
  }
}
console.log("templates", T.length, "missed", miss);
fs.writeFileSync("/tmp/synth/templates.json", JSON.stringify(T));
// evaluate on real labeled glyphs
const real = JSON.parse(fs.readFileSync("/tmp/stress/glyphs.json", "utf8"));
const L = JSON.parse(fs.readFileSync("/tmp/stress/labels.json", "utf8"));
const cls = (v: number[]) => { let b = -2, d = -1; for (const t of T) { let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * t.v[i]; if (s > b) { b = s; d = t.d; } } return [d, b]; };
let ok = 0, tot = 0, lo = 1;
for (const [k, val] of Object.entries<number>(L)) {
  const c = real[+k]; const s = String(val);
  c.g.forEach((g: any, i: number) => { const [d, b] = cls(g.v); tot++; if (d === +s[i]) ok++; else console.log("miss", k, s[i], "->", d, b.toFixed(2)); lo = Math.min(lo, b); });
}
console.log("real digits", ok, "/", tot, "lowest", lo.toFixed(2));
for (const k of []) console.log("junk", k, real[k].g.map((g: any) => cls(g.v).map((x: number) => +x.toFixed(2))));
// leave-one-file-out with rendered + real templates from the other screenshots
let ok2 = 0, tot2 = 0;
const realT: { f: string; d: number; v: number[] }[] = [];
for (const [k, val] of Object.entries<number>(L)) { const c = real[+k]; String(val).split("").forEach((ch, i) => realT.push({ f: c.f, d: +ch, v: c.g[i].v })); }
for (const r of realT) {
  const pool = [...T, ...realT.filter((x) => x.f !== r.f)];
  let b = -2, d = -1; for (const t of pool) { let s = 0; for (let i = 0; i < r.v.length; i++) s += r.v[i] * t.v[i]; if (s > b) { b = s; d = t.d; } }
  tot2++; if (d === r.d) ok2++; else console.log("LOFO miss", r.f.split("/").pop(), r.d, "->", d, b.toFixed(2));
}
console.log("leave-one-file-out with both:", ok2, "/", tot2);
