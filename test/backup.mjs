// The backup server list: what shows when the live list is down or stuck. Needs `npm run preview` on 4173.
import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";
const b = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"], headless: true });
const HOUR = 3_600_000, now = Date.now();
const server = (id, name) => ({ id, name, occupancy: 1, startTs: now - 50 * HOUR, scheduled: false });
const saved = (name, hoursOld, id = 1) => ({ region: "na", type: "veterans", updatedAt: now - hoursOld * HOUR, nextScheduledTs: null, servers: [server(id, name)], closed: [] });
const live = (name, hoursOld, servers = [server(1, name)]) => ({ regions: [{ id: "na", types: { veterans: { fetchedAt: now - hoursOld * HOUR, servers, closed: [] } } }] });
const cases = [
  // name, live answer, GitHub copy, last list in this browser, Servers page, backup note, Home with server 1 pinned
  ["live", live("Live", 0), saved("Github", 3), saved("Browser", 1), /Live/, false, /Live wipes in/],
  ["down, GitHub newest", null, saved("Github", 3), saved("Browser", 5), /Github/, true, /Github wipes in/],
  ["down, browser newest", null, saved("Github", 3), saved("Browser", 1), /Browser/, true, /Browser wipes in/],
  ["down, first visit", null, saved("Github", 3), null, /Github/, true, /Github wipes in/],
  ["stuck live answer", live("Live", 6), saved("Github", 3), null, /Github/, true, /Github wipes in/],
  ["empty live answer", live("", 0, []), saved("Github", 3), null, /Github/, true, /Github wipes in/],
  ["damaged browser copy", null, saved("Github", 3), { servers: 5 }, /Github/, true, /Github wipes in/],
  ["pinned server not in backup", null, saved("Github", 3, 2), null, /isn't in the backup list/, true, /isn't in the backup/],
  ["everything down", null, null, null, /Couldn't load the server list/, false, /Couldn't load the server list/],
  ["backup too old", null, saved("Github", 100), null, /Couldn't load the server list/, false, /Couldn't load the server list/],
];
for (const [name, api, github, browser, want, note, home] of cases) {
  const ctx = await b.createBrowserContext();
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.setViewport(process.env.PHONE ? { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { width: 1400, height: 900 });
  await p.setRequestInterception(true);
  p.on("request", (r) => {
    const send = (json) => r.respond(json ? { contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(json) } : { status: 502 });
    if (r.url().endsWith("/api/servers")) return send(api);
    if (r.url().includes("the-fence/data/servers.json")) return send(github);
    return r.continue();
  });
  await p.evaluateOnNewDocument((last) => {
    localStorage.setItem("fence.snow", "false");
    localStorage.setItem("fence.tour", "true");
    localStorage.setItem("fence.pinnedServer", "1");
    if (last) localStorage.setItem("fence.lastServers", JSON.stringify(last));
  }, browser);
  await p.goto("http://localhost:4173/#servers");
  await p.waitForFunction(() => document.querySelector(".hint.err, .srv-table .star"), { timeout: 10_000 });
  assert.match(await p.$eval(".servers", (e) => e.innerText), want, name);
  assert.equal(!!(await p.$(".srv-backup")), note, `${name}: backup note`);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${name.replace(/\W+/g, "-")}.png` });
  await p.evaluate(() => (location.hash = "home"));
  await p.waitForFunction(() => document.querySelector(".home-wipe") && !document.querySelector(".home-wipe").innerText.includes("Loading"));
  assert.match(await p.$eval(".home-wipe", (e) => e.innerText), home, `${name}: Home`);
  assert.deepEqual(errors, [], name);
  await ctx.close();
  console.log("ok", name);
}
await b.close();
