// ROB RUN's Steam announcements, shared by scripts/fetch-updates.mjs and functions/api/updates.js.
const APP = 4262460; // ROB RUN on Steam
export const NEWS_URL = `https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${APP}&count=40&maxlength=0&feeds=steam_community_announcements`;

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

/** Steam's GetNewsForApp answer as the feed the Updates tab reads. */
export function toUpdates(json) {
  const posts = (json.appnews?.newsitems ?? []).map((n) => {
    const body = clean(n.contents ?? "");
    return {
      id: String(n.gid),
      title: n.title,
      date: n.date,
      url: n.url,
      summary: body.length > 320 ? body.slice(0, 317).replace(/\s\S*$/, "") + "…" : body,
      tags: tagsFor(n.title, body),
      body: n.contents ?? "", // Steam's own markup, drawn by src/SteamText.tsx
    };
  });
  return { fetched: new Date().toISOString(), source: "ROB RUN announcements on Steam", posts };
}
