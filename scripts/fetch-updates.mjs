// Fetches ROB RUN news from Steam and writes public/data/updates.json.
// Run by the scheduled GitHub Action, or by hand: node scripts/fetch-updates.mjs
import fs from "node:fs";

const APP = 4262460; // ROB RUN on Steam
const url = `https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${APP}&count=40&maxlength=0&feeds=steam_community_announcements`;
// NEWS_FILE lets you feed a saved Steam response instead of fetching.
let json;
if (process.env.NEWS_FILE) json = JSON.parse(fs.readFileSync(process.env.NEWS_FILE, "utf8"));
else {
  const res = await fetch(url, { headers: { "User-Agent": "the-fence-fan-site" } });
  if (!res.ok) throw new Error(`Steam answered ${res.status}`);
  json = await res.json();
}
const items = json.appnews?.newsitems ?? [];

const clean = (s) =>
  s
    .replace(/\{STEAM_CLAN_IMAGE\}\S*/g, "")
    .replace(/\[[a-z]+\s[^\]]*(\]|$)/gi, " ")
    .replace(/\[\/?[a-z0-9*]+(=[^\]]*)?\]/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/g, " ")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();

function tagsFor(title, body) {
  const t = title.toLowerCase(), b = body.toLowerCase();
  const tags = [];
  if (/hotfix/.test(t)) tags.push("Hotfix");
  else if (/patch|update/.test(t)) tags.push("Patch");
  if (/christmas|halloween|event|holiday|challenge|award|finals/.test(t) || /christmas|holiday-themed|event/.test(b.slice(0, 300))) tags.push("Event");
  if (/server|maintenance|anti-cheat|schedule/.test(t)) tags.push("Servers");
  if (/out now|out on|release|playtest/.test(t)) tags.push("Launch");
  return tags.length ? tags : ["News"];
}

const posts = items.map((n) => {
  const body = clean(n.contents ?? "");
  return {
    title: n.title,
    date: n.date,
    url: n.url,
    summary: body.length > 320 ? body.slice(0, 317).replace(/\s\S*$/, "") + "…" : body,
    tags: tagsFor(n.title, body),
  };
});

const out = { fetched: new Date().toISOString(), source: "ROB RUN announcements on Steam", posts };
fs.writeFileSync(new URL("../public/data/updates.json", import.meta.url), JSON.stringify(out, null, 1));
console.log(`wrote ${posts.length} posts`);
