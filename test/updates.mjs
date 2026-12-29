// Reading updates on the site, on desktop and phone. Needs `npm run preview` on 4173.
import assert from "node:assert/strict";
import fs from "node:fs";
import puppeteer from "puppeteer-core";
const b = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"], headless: true });
const saved = JSON.parse(fs.readFileSync(new URL("../public/data/updates.json", import.meta.url), "utf8"));
const picture = fs.readFileSync(new URL("../public/data/maps/home.webp", import.meta.url));
// Markup that must not run or break the page, and the unclosed bullets of older posts.
const nasty = {
  id: "1", title: "Nasty", date: 1797601061, url: "https://example.com/nasty", summary: "s", tags: ["News"],
  body: '[p]<img src=x onerror="window.hacked=1"> [url="javascript:window.hacked=1"]click[/url] [Tier 2] a [b]b[/p][list][*]one[*]two[/list][/i]end',
};
const old = { title: "Old feed", date: 1797601060, url: "https://example.com/old", summary: "No body here", tags: ["News"] };
const feed = { ...saved, posts: [nasty, old, ...saved.posts] };
const BASE = "http://localhost:4173/";

for (const [where, viewport] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844, isMobile: true, hasTouch: true }], ["small phone", { width: 320, height: 640, isMobile: true, hasTouch: true }]]) {
  const p = await b.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.setViewport({ ...viewport, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
  await p.setRequestInterception(true);
  p.on("request", (r) => {
    const u = r.url();
    if (u.endsWith("/api/updates")) return r.respond({ contentType: "application/json", body: JSON.stringify(feed) });
    if (u.startsWith("https://clan.akamai.steamstatic.com/images/")) return r.respond({ contentType: "image/webp", body: picture });
    if (!u.startsWith(BASE) && !u.startsWith("data:") && !u.startsWith("blob:")) return r.abort();
    return r.continue();
  });
  await p.evaluateOnNewDocument(() => {
    localStorage.setItem("fence.snow", "false");
    localStorage.setItem("fence.tour", "true");
  });
  const go = async (hash, sel) => { await p.goto(BASE + hash); await p.waitForSelector(sel); };
  const fits = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  // Home opens a post here, and Back returns home.
  await go("#home", ".home-posts a");
  assert.equal(await p.$eval(".home-posts a", (a) => a.getAttribute("href")), "#updates/1");
  await p.click(".home-posts a");
  await p.waitForSelector(".steam-text");
  await p.goBack();
  await p.waitForSelector(".home-posts a");

  // From the list to a post far down, then back to the same place.
  await go("#updates", ".post");
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${where}-list.png`.replace(/ /g, "-") });
  const far = saved.posts[12];
  await p.click(`#post-${far.id}`);
  await p.waitForSelector(".steam-text");
  assert.equal(await p.evaluate(() => scrollY), 0, `${where}: a post opens at its top`);
  assert.equal(await p.$eval(".read-steam", (a) => a.href), far.url);
  await p.click(".read-back");
  await p.waitForSelector(".post");
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(await p.$eval(`#post-${far.id}`, (e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }), `${where}: back at the post`);

  // A post whose feed has no text still goes to Steam.
  assert.equal(await p.$eval(".post:nth-child(2)", (a) => a.href), old.url);

  // Every real post draws, with no markup left over.
  for (const post of saved.posts) {
    await p.evaluate((id) => (location.hash = `updates/${id}`), post.id);
    await p.waitForFunction((t) => document.querySelector(".read .title")?.textContent === t, {}, post.title);
    const text = await p.$eval(".steam-text", (e) => e.innerText);
    assert.ok(text.length > 100, `${post.title}: has text`);
    assert.doesNotMatch(text, /\[\/?[a-z*]|STEAM_CLAN/i, post.title);
    assert.ok(await fits(), `${where}, ${post.title}: page scrolls sideways`);
  }
  await p.evaluate(() => (location.hash = "updates/1"));
  await p.waitForFunction(() => document.querySelector(".read .title")?.textContent === "Nasty");
  assert.equal(await p.evaluate(() => window.hacked), undefined);
  assert.equal(await p.$(".steam-text a"), null);
  assert.equal(await p.$$eval(".steam-text li", (l) => l.map((x) => x.innerText.trim()).join()), "one,two");
  assert.match(await p.$eval(".steam-text", (e) => e.innerText), /\[Tier 2\]/);
  await go("#updates/999", ".read-back");
  await p.waitForFunction(() => document.body.innerText.includes("isn't in the list any more"));

  if (process.env.SHOTS)
    for (const i of [0, 2, 12, 14, 21, 25]) {
      await go("#updates/" + saved.posts[i].id, ".steam-text");
      await p.evaluate(() => document.querySelectorAll("img").forEach((x) => (x.loading = "eager")));
      await new Promise((r) => setTimeout(r, 500));
      await p.screenshot({ path: `${process.env.SHOTS}/${where}-${i}.png`.replace(/ /g, "-"), fullPage: true });
    }
  assert.deepEqual(errors, [], where);
  await p.close();
  console.log("ok", where);
}
await b.close();
