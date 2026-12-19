import puppeteer from "puppeteer-core";
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"], headless: true });
const p = await b.newPage();
await p.setViewport({ width: 1600, height: 1000 });
p.on("pageerror", (e) => console.log("pageerror:", e.message));
p.on("console", (m) => m.type() === "error" && console.log("console:", m.text()));
await p.goto("http://localhost:4173/#collections");
await p.evaluate(() => { localStorage.setItem("robrun.inventory.v1", JSON.stringify({alcohol_1:1,alcohol_8:1,alcohol_4:1,alcohol_box_1:10,car_parts_6:1,car_parts_2:1,watch_6:1,necklace_4:1,laptop_4:1})); localStorage.setItem("fence.name", '"GUNNAR"'); });
await p.reload();
await new Promise(r => setTimeout(r, 1500));
await p.click(".slot.purple");
await new Promise(r => setTimeout(r, 300));
await p.screenshot({ path: "/tmp/shots/t-collections.png" });
for (const t of ["sentence", "crew", "servers", "updates", "shop", "scan"]) {
  await p.goto("http://localhost:4173/#" + t);
  await new Promise(r => setTimeout(r, 1500));
  if (t === "sentence") { const n = await p.$$(".node"); for (const i of [0, 3, 5]) await n[i]?.click(); }
  if (t === "crew") { await p.type(".code-row:nth-of-type(2) input, .code-box .code-row + label + .code-row input", "FENCE1.BIGGY.AAAAAQEBAQoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"); await p.keyboard.press("Enter"); await new Promise(r => setTimeout(r, 400)); }
  await p.screenshot({ path: `/tmp/shots/t-${t}.png` });
}
await b.close();
