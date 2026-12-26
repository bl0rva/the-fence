// The first-visit tour, on desktop and phones. Needs `npm run preview` on 4173. SHOTS=dir saves a picture of each stop.
import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";
const b = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"], headless: true });
const HOUR = 3_600_000, now = Date.now();
const names = ["Broken Springs", "San Rio", "Coastal Rio", "Desert Laguna", "Grand Cerro", "Sunny Peak", "Pine Heights", "Lone Loma"];
const list = {
  updatedAt: now,
  regions: [{ id: "na", types: { veterans: { fetchedAt: now, closed: [], servers: Array.from({ length: 60 }, (_, i) => ({ id: 9000 - i, name: names[i % 8], occupancy: i % 3, startTs: now - (1 + i * 2.6) * HOUR, scheduled: i % 9 === 1 })) } } }],
};
const touch = { isMobile: true, hasTouch: true };
const views = [
  ["desktop", { width: 1440, height: 900 }],
  ["phone", { width: 390, height: 844, ...touch }],
  ["small-phone", { width: 320, height: 568, ...touch }],
  ["sideways-phone", { width: 844, height: 390, ...touch }],
];
const titles = ["Collections", "Scan", "Keys and Map", "Crew", "Servers"];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await Promise.all(views.map(async ([where, viewport]) => {
  const open = async (store = {}, { hash = "home", up = true } = {}) => {
    const ctx = await b.createBrowserContext();
    const p = await ctx.newPage();
    p.errors = [];
    p.on("pageerror", (e) => p.errors.push(e.message));
    await p.setViewport({ ...viewport, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
    await p.setRequestInterception(true);
    p.on("request", (r) =>
      !r.url().includes("/api/servers") ? r.continue() : up ? r.respond({ contentType: "application/json", body: JSON.stringify(list) }) : r.respond({ status: 503, body: "" }),
    );
    await p.evaluateOnNewDocument((s) => {
      if (sessionStorage.set) return;
      sessionStorage.set = "1";
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v));
    }, { "fence.snow": false, ...store });
    await p.goto(`http://localhost:4173/#${hash}`, { waitUntil: "load" });
    await p.waitForSelector(".app");
    await wait(500);
    return p;
  };
  const title = (p) => p.evaluate(() => document.querySelector("#tour-title")?.textContent ?? null);
  const until = async (p, t) => {
    await p.waitForFunction((t) => (document.querySelector("#tour-title")?.textContent ?? null) === t, { timeout: 5000 }, t).catch(async () => assert.fail(`${where}: wanted "${t}", got "${await title(p)}"`));
    await wait(700);
  };
  // a real click at the spot, so anything covering the button fails the test
  const press = async (p, text) => {
    const at = await p.evaluate((text) => {
      const e = [...document.querySelectorAll(".tour-card button")].find((x) => x.textContent.trim() === text);
      const r = e.getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    }, text);
    await p.mouse.click(...at);
  };
  const hit = (p, sel) =>
    p.evaluate((sel) => {
      const e = document.querySelector(sel), r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return e === t || e.contains(t);
    }, sel);

  // someone new, all the way through
  const p = await open();
  await until(p, "New to The Fence?");
  const shot = async (n) => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/${where}-${n}.png` });
  await shot(0);
  await press(p, "Start the tour");
  for (const [i, t] of titles.entries()) {
    await until(p, t);
    await shot(i + 1);
    const fit = await p.evaluate(() => {
      const c = document.querySelector(".tour-card").getBoundingClientRect(), r = document.querySelector(".tour-ring")?.getBoundingClientRect();
      return { c: c.toJSON(), r: r?.toJSON(), over: document.documentElement.scrollWidth > innerWidth, H: innerHeight, W: innerWidth };
    });
    assert.ok(fit.c.left >= 0 && fit.c.top >= 0 && fit.c.right <= fit.W && fit.c.bottom <= fit.H, `${where}, ${t}: the card is off screen ${JSON.stringify(fit)}`);
    assert.ok(fit.r, `${where}, ${t}: nothing is lit`);
    assert.ok(!fit.over, `${where}, ${t}: the page scrolls sideways`);
    const overlap = Math.min(fit.c.bottom, fit.r.bottom) - Math.max(fit.c.top, fit.r.top);
    // no room for both on a phone's side, or for the crew box on the smallest phones; on a PC the last card sits over the list's empty edge
    if (where !== "sideways-phone" && !(where === "small-phone" && i === 3) && !(where === "desktop" && i === 4)) assert.ok(overlap <= 0, `${where}, ${t}: the card covers what it points at by ${overlap}`);
    if (i === 0 && where !== "sideways-phone") {
      assert.ok(await hit(p, ".set-card .slot"), `${where}: the lit item can't be tapped`);
      await p.click(".set-card .slot");
      await p.waitForSelector(".drawer");
      assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector(".tour")).display), "none");
      await p.keyboard.press("Escape");
      await wait(300);
      assert.equal(await title(p), t, `${where}: Escape closed the tour along with the item`);
    }
    if (i === 1) assert.ok(!(await hit(p, ".detect-bar .primary")), `${where}: Scan can be used mid-tour`);
    if (i === 3) {
      await p.type(".tour-card input", "moth");
      await wait(200);
      assert.equal(await p.evaluate(() => localStorage.getItem("fence.name")), '"MOTH"');
      assert.ok(await p.$(".tour-card input"), `${where}: the name field vanished while typing`);
    }
    if (i < 4) await press(p, "Next");
  }
  assert.ok(await hit(p, ".star"), `${where}: the star can't be tapped`);
  await p.click(".star");
  await p.waitForFunction(() => location.hash === "#home" && !document.querySelector(".tour"), { timeout: 5000 });
  await p.waitForFunction(() => /Broken Springs wipes in/.test(document.querySelector(".home").textContent), { timeout: 5000 });
  await p.reload();
  await wait(600);
  assert.equal(await title(p), null, `${where}: the tour came back`);
  // again, from the link, then out with the back button and Escape
  if (where === "desktop") await p.evaluate(() => [...document.querySelectorAll("footer button")].find((x) => x.textContent === "Take the tour").click());
  else {
    await p.click(".phone-nav button");
    await p.evaluate(() => [...document.querySelectorAll(".more-row")].find((x) => x.textContent.includes("Take the tour")).click());
  }
  await until(p, titles[0]);
  await press(p, "Next");
  await until(p, titles[1]);
  await p.goBack();
  await until(p, titles[0]);
  await p.keyboard.press("Escape");
  await until(p, null);
  assert.deepEqual(p.errors, [], where);

  // skipping is for good, and the sign-in window opens over the welcome
  const s = await open();
  await until(s, "New to The Fence?");
  await press(s, "I already have an account");
  await s.waitForSelector(".account-sheet");
  assert.ok(await hit(s, ".account-sheet h2"), `${where}: the tour covers the sign-in window`);
  await s.keyboard.press("Escape");
  await s.waitForFunction(() => !document.querySelector(".account-wrap"));
  await until(s, "New to The Fence?");
  await press(s, "Skip");
  await until(s, null);
  await s.reload();
  await wait(600);
  assert.equal(await title(s), null, `${where}: skipped, but it came back`);

  // people who already use the site don't get it
  for (const store of [{ "robrun.inventory.v1": { watch_5: 1 } }, { "fence.name": "VEX" }, { "fence.pinnedServer": 9000 }, { "fence.keyRuns": [1] }]) {
    assert.equal(await title(await open(store)), null, `${where}: offered to someone with ${Object.keys(store)}`);
  }
  // a link to another page isn't interrupted, and the offer waits on Home
  const l = await open({}, { hash: "map" });
  assert.equal(await title(l), null);
  await l.evaluate(() => (location.hash = "home"));
  await until(l, "New to The Fence?");

  // server list down: the last stop still ends
  const d = await open({}, { up: false });
  await press(d, "Start the tour");
  for (const t of titles.slice(0, 4)) {
    await until(d, t);
    await press(d, "Next");
  }
  await until(d, titles[4]);
  await press(d, "Finish");
  await until(d, null);
  assert.deepEqual(d.errors, [], where);
  console.log("ok", where);
})).finally(() => b.close());
