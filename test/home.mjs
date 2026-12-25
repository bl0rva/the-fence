// The home page: wipe countdown in every state, on desktop and phone. Needs `npm run preview` on 4173.
import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";
const b = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"], headless: true });
const HOUR = 3_600_000, now = Date.now();
const server = (id, name, wipesInH) => ({ id, name, occupancy: 1, startTs: now - (168 - wipesInH) * HOUR + 30_000, scheduled: false });
const list = {
  updatedAt: now,
  regions: [{ id: "na", types: { veterans: {
    fetchedAt: now,
    servers: [server(1, "Santa Desierto", 36.5), server(2, "Pine Heights", 5.25), server(3, "Lone Loma", 0.5), server(5, "Old Town", 36.5 - 168)],
    closed: [{ id: 4, name: "Dusty Mirador", startTs: now - 200 * HOUR, lastSeen: now - 30 * HOUR }],
  } } }],
};
const cases = [
  // name, pinned id, server list up, expected text
  ["pinned", 1, true, /Santa Desierto wipes in\s*1d\s*12h\s*30m/],
  ["under a day", 2, true, /Pine Heights wipes in\s*5h\s*15m/],
  ["under an hour", 3, true, /Lone Loma wipes in\s*30m\s*\d\ds/],
  ["second week", 5, true, /Old Town wipes in\s*1d\s*12h\s*30m/],
  ["closed", 4, true, /Dusty Mirador has closed/i],
  ["gone", 99, true, /Your server has closed/i],
  ["not pinned", null, true, /Which server are you on\?/i],
  ["list down", 1, false, /Couldn't load the server list/],
];
for (const [where, viewport] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844, isMobile: true, hasTouch: true }], ["small phone", { width: 320, height: 640, isMobile: true, hasTouch: true }]]) {
  for (const [name, pinned, up, want] of cases) {
    const ctx = await b.createBrowserContext();
    const p = await ctx.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.setViewport(viewport);
    await p.setRequestInterception(true);
    p.on("request", (r) => {
      const u = r.url();
      if (u.endsWith("/api/servers")) return r.respond(up ? { contentType: "application/json", body: JSON.stringify(list) } : { status: 503 });
      if (u.includes("servers.json") && !up) return r.respond({ status: 503 });
      if (u.endsWith("/api/updates")) return r.respond({ status: 503 }); // use the saved copy
      return r.continue();
    });
    await p.evaluateOnNewDocument((id) => {
      localStorage.setItem("fence.snow", "false");
      localStorage.setItem("fence.tour", "true"); // not this test
      localStorage.setItem("fence.pinnedServer", JSON.stringify(id));
    }, pinned);
    await p.goto("http://localhost:4173/");
    await p.waitForFunction(() => document.querySelector(".home-posts a") && !document.querySelector(".home-wipe")?.innerText.includes("Loading"), { timeout: 10_000 });
    const text = await p.$eval(".home-wipe", (e) => e.innerText);
    assert.match(text, want, `${where}, ${name}`);
    assert.equal(await p.$$eval(".home-posts a", (a) => a.length), 4);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where}, ${name}: page scrolls sideways`);
    assert.deepEqual(errors, [], `${where}, ${name}`);
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${where}-${name}.png`.replace(/ /g, "-") });
    await p.click(pinned && up && pinned < 4 ? "a.home-wipe" : ".home-head a");
    await p.waitForFunction(() => ["#servers", "#updates"].includes(location.hash));
    await ctx.close();
  }
  console.log("ok", where);
}
await b.close();
