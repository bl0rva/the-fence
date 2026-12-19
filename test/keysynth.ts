import fs from "node:fs";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import { buildTemplate, Detector, type Template } from "../src/detect/detector";
const root = new URL("..", import.meta.url).pathname;
const catalog = JSON.parse(fs.readFileSync(`${root}/public/data/catalog.json`, "utf8"));
const keyIds: string[] = JSON.parse(fs.readFileSync(`${root}/public/data/keys.json`, "utf8")).keys.map((k: any) => k.id);
const distract: string[] = JSON.parse(fs.readFileSync(`${root}/public/data/distractors.json`, "utf8"));
const png = (f: string) => { const p = PNG.sync.read(fs.readFileSync(f)); return { width: p.width, height: p.height, data: p.data }; };
const items = [...catalog.items.map((i: any) => i.id), ...keyIds].map((id) => buildTemplate(id, png(`${root}/public/data/icons/${id}.png`))).filter(Boolean) as Template[];
const dis = distract.map((d) => buildTemplate(d, png(`${root}/public/data/distractors/${d}.png`))).filter(Boolean) as Template[];
const det = new Detector(items, dis);
const raw = jpeg.decode(fs.readFileSync("/tmp/ref/samples/synthetic_1440.jpg"), { useTArray: true, formatAsRGBA: true });
const W = raw.width, d = raw.data;
// boxes of square-ish slots to overwrite
const boxes = [[1299,348,1366,415],[1465,348,1532,415],[1133,351,1200,414],[1384,353,1449,411],[1051,514,1117,580],[1132,512,1201,581]];
const pick = ["vip_key_3","room_key_5","safe_key_9","yacht_key_1","room_key_12","safe_key_2"];
boxes.forEach(([x1,y1,x2,y2], i) => {
  const ic = png(`${root}/public/data/icons/${pick[i]}.png`);
  // clear old item: fill padded box with colour sampled just left of it
  const pad=6, bg=((y1-pad-2)*W + x1-pad-2)*4;
  const col=[d[bg],d[bg+1],d[bg+2]];
  for (let y=y1-pad;y<y2+pad;y++) for (let x=x1-pad;x<x2+pad;x++){const t=(y*W+x)*4;for(let c=0;c<3;c++)d[t+c]=col[c];}
  // alpha bbox of icon
  let ax1=1e9,ay1=1e9,ax2=0,ay2=0;
  for(let y=0;y<ic.height;y++)for(let x=0;x<ic.width;x++)if(ic.data[(y*ic.width+x)*4+3]>20){ax1=Math.min(ax1,x);ay1=Math.min(ay1,y);ax2=Math.max(ax2,x);ay2=Math.max(ay2,y);}
  const iw=ax2-ax1+1, ih=ay2-ay1+1, sc=0.58;
  const ow=Math.round(iw*sc), oh=Math.round(ih*sc), ox=Math.round((x1+x2-ow)/2), oy=Math.round((y1+y2-oh)/2);
  for (let y=0;y<oh;y++) for (let x=0;x<ow;x++) {
    const sx = ax1+Math.floor(x/sc), sy = ay1+Math.floor(y/sc);
    const s = (sy*ic.width+sx)*4, a = ic.data[s+3]/255, t = ((oy+y)*W + ox+x)*4;
    for (let c=0;c<3;c++) d[t+c] = Math.round(ic.data[s+c]*a + d[t+c]*(1-a));
  }
});
fs.writeFileSync("/tmp/keys/synth.jpg", jpeg.encode({ width: W, height: raw.height, data: d }, 92).data);
const r = det.analyze({ width: W, height: raw.height, data: d });
const got = r.detections.map((x) => x.id);
console.log("expected", pick.join(","));
console.log("found", got.join(","));
console.log("keys hit", pick.filter((p) => got.includes(p)).length, "/", pick.length);
