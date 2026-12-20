import puppeteer from "puppeteer-core";
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = b.defaultBrowserContext(); await ctx.overridePermissions("http://localhost:4173", ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1200 });
p.on("pageerror", e => console.log("ERR", e.message));
await p.goto("http://localhost:4173/#map"); await new Promise(r=>setTimeout(r,500));
await p.evaluate(() => { localStorage.clear(); localStorage.setItem("fence.snow", "false"); }); await p.reload(); await p.waitForSelector(".map-pin");
const pos = (name) => p.evaluate((n) => { const e = [...document.querySelectorAll(".map-pin")].find(x => x.title.startsWith(n)); const r = e.getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height)]; }, name);
await p.evaluate(() => [...document.querySelectorAll("button")].find(x => x.textContent === "Fix pins").click());
const box = await (await p.$(".map-box")).boundingBox();
const moves = { "Looty Bay Bank": [0.80, 0.30], "Police Station": [0.50, 0.60], "Ocean Breeze": [0.30, 0.80] };
const before = await pos("Gas Station");
for (const [n, [u, v]] of Object.entries(moves)) {
  const [x, y] = await pos(n);
  await p.mouse.move(x, y - 8); await p.mouse.down(); await p.mouse.move(box.x + box.width * u, box.y + box.height * v, { steps: 5 }); await p.mouse.up();
  await new Promise(r=>setTimeout(r,200));
}
console.log("anchors", await p.evaluate(() => localStorage.getItem("fence.map.anchors")));
console.log("gas station moved from", before, "to", await pos("Gas Station"));
await p.evaluate(() => [...document.querySelectorAll("button")].find(x => x.textContent === "Copy positions").click()); await new Promise(r=>setTimeout(r,300));
console.log("clipboard", (await p.evaluate(() => navigator.clipboard.readText())).slice(0, 200));
await b.close();
