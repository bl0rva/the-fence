import puppeteer from "puppeteer-core";
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: "new",
  args: ["--no-sandbox", "--auto-accept-this-tab-capture", "--auto-select-tab-capture-source-by-title=GAME", "--window-size=2560,1600"],
  defaultViewport: null });
const game = await b.newPage(); await game.setViewport({ width: 2560, height: 1440 }); await game.goto("http://localhost:8099/");
const site = await b.newPage(); await site.setViewport({ width: 1400, height: 900 });
await site.goto("http://localhost:4173/#scan");
await site.evaluate(() => { localStorage.clear(); localStorage.setItem("fence.snow", "false"); }); await site.reload();
await site.waitForFunction(() => document.body.innerText.includes("Ready ("), { timeout: 60000 });
const inv = () => site.evaluate(() => JSON.parse(localStorage.getItem("robrun.inventory.v1") || "{}"));
const total = (o) => Object.values(o).reduce((a, n) => a + n, 0);
const clickText = (t) => site.evaluate((t) => [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === t).click(), t);
await clickText("Share your game window");
const t0 = Date.now();
for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 8000)); const st = await site.evaluate(() => [document.body.innerText.split("\n").filter(l => /Checked|No inv/.test(l)).join("|"), localStorage.getItem("fence.autoMark"), localStorage.getItem("robrun.inventory.v1")]); console.log(st.join(" ~ ").slice(0, 200)); if (st[2] && st[2].length > 3) break; }
const a = await inv(); console.log("first add after", ((Date.now() - t0) / 1000).toFixed(1), "s, items", total(a), "phone_1", a.phone_1);
// go to another site tab, change game screen to the drag-ghost frame then back
await site.evaluate(() => { location.hash = "keys"; });
console.log("live dot on Scan tab:", await site.evaluate(() => !!document.querySelector(".live-dot")));
await game.bringToFront();
const runs = async () => site.evaluate(() => window.__scans || 0);
const phone = () => site.evaluate(() => JSON.parse(localStorage.getItem("robrun.inventory.v1") || "{}").phone_1);
const vis = () => site.evaluate(() => document.visibilityState);
console.log("site visibility", await vis());
await game.evaluate(() => (document.getElementById("i").src = "drag_opaque.jpg"));
for (let i = 0; i < 4; i++) { await new Promise(r => setTimeout(r, 6000)); console.log("ghost phase phone_1 =", await phone()); }
await game.evaluate(() => (document.getElementById("i").src = "storage_1440.jpg"));
for (let i = 0; i < 4; i++) { await new Promise(r => setTimeout(r, 6000)); console.log("back phase phone_1 =", await phone()); }
await game.evaluate(() => (document.getElementById("i").src = "synthetic_1440.jpg"));
for (let i = 0; i < 4; i++) { await new Promise(r => setTimeout(r, 6000)); console.log("new screen vial_5 =", await site.evaluate(() => JSON.parse(localStorage.getItem("robrun.inventory.v1") || "{}").vial_5)); }
await b.close();
