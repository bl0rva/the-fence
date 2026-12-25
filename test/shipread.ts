// Shipments window reader.  npx tsx test/shipread.ts [folder of .png screenshots]
// SIZES=1920x1080x48 draws only that size, so sizes can run side by side.
// Draws trees with the real tile art at many zooms, then reads any real screenshots given.
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { buildTileArt, isShipmentsOpen, newUnlocks, readShipments, stillToCheck, type ShipmentNode } from "../src/detect/shipments";
import type { RGBA } from "../src/detect/detector";

const root = path.resolve(import.meta.dirname, "..");
const png = (f: string): RGBA => { const p = PNG.sync.read(fs.readFileSync(f)); return { width: p.width, height: p.height, data: p.data }; };
const d = JSON.parse(fs.readFileSync(`${root}/public/data/shipments.json`, "utf8"));
const nodes: (ShipmentNode & { category: string; tier: number })[] = d.nodes;
const atlas = png(`${root}/public/data/shipments/tiles.png`);
const art = buildTileArt(nodes, atlas, d.atlas.size, d.atlas.columns);

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

/** One branch: columns of tiles joined by lines, `on` ones light, the rest dark and grey. */
function draw(ids: string[], on: Set<string>, tile: number, W: number, H: number, ox: number, oy: number): RGBA {
  const data = new Uint8ClampedArray(W * H * 4);
  const put = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = 62 + (y / H) * 14 + rnd() * 3; put(x, y, v + 1, v, v); }
  const px = tile * 1.19, py = tile * 1.79, line = Math.max(2, Math.round(tile / 28));
  const cols = Math.floor((W - ox) / px);
  ids.forEach((id, k) => {
    const x0 = Math.round(ox + (k % cols) * px), y0 = Math.round(oy + Math.floor(k / cols) * py);
    const lit = on.has(id), idx = nodes.findIndex((n) => n.id === id);
    const v = lit ? 184 : 40;
    for (let y = Math.round(y0 + tile); y < y0 + py; y++) for (let l = 0; l < line; l++) put(Math.round(x0 + tile / 2) + l, y, v, v, v);
    const ax = (idx % d.atlas.columns) * 64, ay = Math.floor(idx / d.atlas.columns) * 64;
    for (let y = 0; y < tile; y++)
      for (let x = 0; x < tile; x++) {
        const fx = Math.min(62.99, Math.max(0, ((x + 0.5) * 64) / tile - 0.5)), fy = Math.min(62.99, Math.max(0, ((y + 0.5) * 64) / tile - 0.5));
        const ix = Math.floor(fx), iy = Math.floor(fy), dx = fx - ix, dy = fy - iy;
        const c = [0, 1, 2].map((ch) => {
          const p = (xx: number, yy: number) => atlas.data[((ay + yy) * atlas.width + ax + xx) * 4 + ch];
          return (p(ix, iy) * (1 - dx) + p(ix + 1, iy) * dx) * (1 - dy) + (p(ix, iy + 1) * (1 - dx) + p(ix + 1, iy + 1) * dx) * dy;
        });
        if (lit) put(x0 + x, y0 + y, c[0], c[1], c[2]);
        else {
          const icon = Math.max(...c.map((v, k) => Math.abs(v - [153, 151, 147][k]))) > 10;
          const g = icon ? ((0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) ** 2.2 / 2 + 47 ** 2.2 / 2) ** (1 / 2.2) : 47;
          put(x0 + x, y0 + y, g, g, g);
        }
      }
  });
  return { width: W, height: H, data };
}

let bad = 0;
const check = (name: string, ok: boolean, note = "") => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${note && " " + note}`); };

const sizes = process.env.SIZES?.split(",").map((s) => s.split("x").map(Number));
for (const [W, H, tile] of sizes ?? [[1920, 1080, 100], [1920, 1080, 67], [1920, 1080, 48], [2560, 1440, 134], [1280, 720, 67], [3840, 2160, 200]]) {
  let missed: string[] = [], wrong: string[] = [], ms = 0, dark = 0, darkAll = 0;
  for (const cat of d.categories) {
    const ids = nodes.filter((n) => n.category === cat.id).map((n) => n.id);
    const on = new Set<string>();
    for (const id of ids) if (rnd() < 0.4) for (const x of [id, ...newUnlocks(nodes, [], [id])]) on.add(x);
    // only tiles that fit wholly on screen count
    const ox = 30, oy = 30, cols = Math.floor((W - ox) / (tile * 1.19));
    const rows = Math.floor((H - oy - tile * 1.79) / (tile * 1.79)) + 1;
    const seen = ids.slice(0, cols * rows);
    const img = draw(seen, on, tile, W, H, ox, oy);
    const t = performance.now();
    const read = readShipments(img, art);
    const got = read.unlocked.map((u) => u.id);
    dark += read.locked.length;
    darkAll += seen.filter((x) => !on.has(x)).length;
    wrong = wrong.concat(read.locked.filter((x) => on.has(x) || !seen.includes(x)).map((x) => `locked:${x}`));
    ms = Math.max(ms, performance.now() - t);
    const want = seen.filter((x) => on.has(x));
    missed = missed.concat(want.filter((x) => !got.includes(x)));
    wrong = wrong.concat(got.filter((x) => !on.has(x)));
  }
  check(`drawn tree ${W}x${H}, ${tile} px tiles`, !missed.length && !wrong.length, `slowest ${ms | 0} ms locked read ${dark}/${darkAll} missed=${missed} wrong=${wrong}`);
}

// one of three tiles with the same picture is on screen: claim only the first
{
  const img = draw(["car_ecu_3"], new Set(["car_ecu_3"]), 100, 1920, 1080, 300, 300);
  check("shared picture claims only the first", readShipments(img, art).unlocked.map((u) => u.id).join() === "car_ecu_1");
}
check("unlocks bring what they need", newUnlocks(nodes, ["fukurou_tensa"], ["car_ecu_2"]).sort().join() === "car_ecu_1,car_ecu_2");

{
  const cars = nodes.filter((n) => n.category === "cars");
  const all = cars.map((n) => n.id);
  check("nothing seen: only the first tiles need checking", stillToCheck(cars, [], []).sort().join() === "fukurou_tensa,longhorn_van,romanov_r8");
  check("a locked tile settles what follows", stillToCheck(cars, ["fukurou_tensa"], ["longhorn_van", "romanov_r8", "car_ecu_1", "royal_e", "car_engine_cooling_1"]).join() === "car_steering_rack_1");
  check("all unlocked: nothing left", !stillToCheck(cars, all, []).length);
}

const dir = process.argv[2];
if (dir) for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".png"))) {
  const img = png(path.join(dir, f));
  const t = performance.now();
  const r = readShipments(img, art);
  console.log(`\n${f} open=${isShipmentsOpen(img)} ${img.width}x${img.height} ${(performance.now() - t) | 0} ms, ${r.unknown.length} unknown at ${JSON.stringify(r.unknown.map((b) => b.slice(0, 2)))}`);
  console.log(`  locked: ${r.locked.join(", ")}`);
  for (const u of r.unlocked) console.log(`  ${u.id} ${u.score.toFixed(3)} at ${u.box.slice(0, 2)}`);
}
process.exit(bad ? 1 : 0);
