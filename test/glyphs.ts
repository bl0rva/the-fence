import fs from "node:fs"; import jpeg from "jpeg-js";
import { glyphsAt } from "../src/detect/stack";
const dump = JSON.parse(fs.readFileSync("/tmp/stress/dump.json", "utf8"));
const out: any[] = [];
for (const [f, v] of Object.entries<any>(dump)) {
  const raw = jpeg.decode(fs.readFileSync(f), { useTArray: true, formatAsRGBA: true });
  const img = { width: raw.width, height: raw.height, data: raw.data };
  for (const z of v.zones) {
    const p = 62 * z.scale, [x0, y0, x1, y1] = z.box;
    const cols = Math.round((x1 - x0) / p), rows = Math.round((y1 - y0) / p);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const g = glyphsAt(img, x0 + (c + 1) * p, y0 + (r + 1) * p, z.scale);
      if (g.length) out.push({ f, zone: z.key, r, c, g: g.map((x) => ({ b: [x.x1, x.y1, x.x2, x.y2], v: Array.from(x.v) })) });
    }
  }
}
fs.writeFileSync("/tmp/stress/glyphs.json", JSON.stringify(out));
console.log(out.length, "cells with numbers");
