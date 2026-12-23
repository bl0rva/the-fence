// The move from the old GitHub address to thefence.vip, with both sites served from dist/.
// Run after `npm run build`: node test/move.mjs   (CHROME overrides the browser path)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const OLD = "https://bl0rva.github.io/the-fence/", NEW = "https://thefence.vip/";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const live = {
  servers: { ok: true, updatedAt: Date.now(), regions: [{ id: "na", types: { veterans: { fetchedAt: Date.now(), servers: [{ id: 9999, name: "Live Test City", occupancy: 1, startTs: Date.now() - 60000 }] } } }] },
  updates: { fetched: new Date().toISOString(), source: "test", posts: [{ title: "Live test post", date: 1797601061, url: "https://example.com", summary: "", tags: ["News"] }] },
};
let newSiteUp = false, apiUp = true;
const b = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });

async function open(ctx, url) {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => { throw e; });
  p.dialogs = [];
  p.on("dialog", (d) => { p.dialogs.push(d.message()); if (p.answer ?? true) d.accept(); else d.dismiss(); });
  await p.setRequestInterception(true);
  p.on("request", (r) => {
    const u = r.url().split(/[?#]/)[0];
    const site = u.startsWith(OLD) ? OLD : u.startsWith(NEW) && newSiteUp ? NEW : null;
    if (!site) return u.startsWith("http") ? r.abort() : r.continue();
    const rel = u.slice(site.length) || "index.html";
    const api = rel.match(/^api\/(\w+)$/);
    if (api) return apiUp ? r.respond({ contentType: "application/json", body: JSON.stringify(live[api[1]]) }) : r.respond({ status: 502, body: "{}" });
    const f = path.join("dist", rel);
    if (!fs.existsSync(f)) return r.respond({ status: 404, body: "" });
    r.respond({ contentType: TYPES[path.extname(f)], headers: rel === "ready.json" ? { "Access-Control-Allow-Origin": "https://bl0rva.github.io" } : {}, body: fs.readFileSync(f) });
  });
  await p.goto(url);
  await p.waitForSelector(".stats-bar");
  return p;
}
const saved = (p) => p.evaluate(() => ({ ...localStorage }));
const put = (p, o) => p.evaluate((o) => { for (const k in o) localStorage.setItem(k, o[k]); }, o);
const progress = { "robrun.inventory.v1": '{"vip_key_5":2,"alcohol_1":3}', "fence.name": '"ZOË 🦊"', "fence.packed": "[4]", "fence.pinnedServer": "77", "fence.snow": "false" };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const ctx = await b.createBrowserContext();
let p = await open(ctx, OLD);
await put(p, progress); await p.reload(); await p.waitForSelector(".stats-bar"); await wait(500);
assert.equal(await p.$(".move-banner"), null, "no banner while thefence.vip is down");

newSiteUp = true;
await p.reload(); await p.waitForSelector(".move-banner");
if (process.env.SHOT) { await p.setViewport({ width: 1280, height: 500, deviceScaleFactor: 2 }); await wait(500); await p.screenshot({ path: process.env.SHOT }); }
await Promise.all([p.waitForNavigation(), p.click(".move-banner button")]);
await p.waitForSelector(".stats-bar");
assert.equal(p.url(), NEW + "#collections", "progress is gone from the address bar");
const got = await saved(p);
for (const k in progress) assert.equal(got[k], progress[k], k);
assert.deepEqual(p.dialogs, [], "no questions on a fresh browser");
assert.equal(await p.$(".move-banner"), null, "no banner on the new site");

// moving again over existing progress asks first, and "no" keeps what's there
await put(p, { "robrun.inventory.v1": '{"watch_6":1}' });
p.answer = false;
await p.goto(OLD); await p.waitForSelector(".move-banner");
await Promise.all([p.waitForNavigation(), p.click(".move-banner button")]);
await p.waitForSelector(".stats-bar");
assert.equal(p.dialogs.length, 1);
assert.equal((await saved(p))["robrun.inventory.v1"], '{"watch_6":1}');

// a link that didn't come from the old site asks even on a fresh browser; a broken one changes nothing
const ctx2 = await b.createBrowserContext();
p = await open(ctx2, NEW + "#move=not-real");
assert.equal(p.dialogs.length, 1);
assert.equal(new URL(p.url()).hash, "#collections");

// live endpoints, then the fallbacks
const text = () => p.evaluate(() => document.body.innerText);
await p.goto(NEW + "#servers"); await p.reload(); await wait(700);
assert.match(await text(), /Live Test City/i);
await p.goto(NEW + "#updates"); await wait(700);
assert.match(await text(), /Live test post/i);
apiUp = false;
await p.reload(); await wait(700);
assert.match(await text(), /We made the finals!/i, "saved updates when the live ones are down");
await p.goto(NEW + "#servers"); await p.reload(); await wait(700);
assert.match(await text(), /live list is down/i, "an old server list isn't shown as current");
await b.close();
console.log("move: all checks passed");
