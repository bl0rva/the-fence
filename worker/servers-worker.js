// The Fence: Cloudflare Worker (free plan).
// 1. Server-list relay: the site's Servers tab reads NA Veterans from here (at most one
//    request a minute to robrunserverlist.com).
// 2. Discord alerts (optional): every 5 minutes it posts new NA Veterans servers and new
//    ROB RUN Steam announcements to a Discord channel. Needs, in the worker's settings:
//    a secret DISCORD_WEBHOOK, a KV namespace bound as STATE, and a cron trigger "*/5 * * * *".
const SOURCE = "https://robrunserverlist.com/api/servers";
const STEAM = "https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=4262460&count=10&maxlength=300&feeds=steam_community_announcements";
const SITE = "https://bl0rva.github.io"; // only the old address reads this relay; thefence.vip has its own (functions/api)
const SITE_URL = "https://thefence.vip/#servers"; // where Discord alerts link
const CORS = { "Access-Control-Allow-Origin": SITE, "Access-Control-Allow-Methods": "GET", Vary: "Origin" };
const UA = { Accept: "application/json", "User-Agent": "the-fence-fan-site" };

let saved = null; // last relay answer
let savedAt = 0;

async function naVeterans() {
  const up = await fetch(SOURCE, { headers: UA });
  if (!up.ok) throw new Error(`robrunserverlist ${up.status}`);
  const json = await up.json();
  const na = (json.regions || [])
    .filter((r) => r.id === "na")
    .map((r) => ({ ...r, types: { veterans: r.types && r.types.veterans } }));
  return { ok: true, updatedAt: json.updatedAt, regions: na };
}

async function discord(env, payload) {
  const r = await fetch(env.DISCORD_WEBHOOK, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  if (!r.ok) console.log("discord", r.status, await r.text());
}

async function checkServers(env) {
  const feed = await naVeterans();
  const servers = feed.regions[0]?.types?.veterans?.servers || [];
  if (!servers.length) return;
  const known = JSON.parse((await env.STATE.get("servers")) || "null");
  const ids = servers.map((s) => s.id);
  // remember the current list plus anything seen recently (so a server dropping out for a
  // moment isn't announced twice). Saved before posting, so a Discord hiccup never repeats.
  const keep = [...new Set([...ids, ...(known || [])])].slice(0, 400);
  if (!known || ids.some((i) => !known.includes(i))) await env.STATE.put("servers", JSON.stringify(keep));
  if (known) {
    const fresh = servers.filter((s) => !known.includes(s.id));
    for (const s of fresh.slice(0, 5)) {
      const opened = Math.floor((s.startTs || Date.now()) / 1000);
      await discord(env, {
        username: "The Fence",
        embeds: [{
          title: `🆕 New NA Veterans server: ${s.name}`,
          url: SITE_URL,
          description: `Server **#${s.id}** opened <t:${opened}:R>. Wipes <t:${opened + 7 * 24 * 3600}:R>.`,
          color: 0xc6f432,
        }],
      });
    }
  }
}

async function checkNews(env) {
  const r = await fetch(STEAM, { headers: UA });
  if (!r.ok) return;
  const items = (await r.json()).appnews?.newsitems || [];
  if (!items.length) return;
  const known = JSON.parse((await env.STATE.get("news")) || "null");
  const ids = items.map((n) => n.gid);
  if (!known || ids.some((i) => !known.includes(i))) await env.STATE.put("news", JSON.stringify([...new Set([...ids, ...(known || [])])].slice(0, 50)));
  if (known) {
    const fresh = items.filter((n) => !known.includes(n.gid)).reverse();
    for (const n of fresh.slice(0, 3)) {
      const text = (n.contents || "").replace(/\{STEAM_CLAN_IMAGE\}\S*/g, "").replace(/\[[^\]]*\]/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      await discord(env, {
        username: "The Fence",
        embeds: [{ title: `📢 ${n.title}`, url: n.url, description: text.slice(0, 280) + (text.length > 280 ? "…" : ""), color: 0x5fd0ff }],
      });
    }
  }
}

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (!saved || Date.now() - savedAt > 60_000) {
      try {
        saved = JSON.stringify(await naVeterans());
        savedAt = Date.now();
      } catch {
        // keep serving the last good answer
      }
    }
    if (!saved) return new Response('{"ok":false}', { status: 502, headers: { ...CORS, "Content-Type": "application/json" } });
    return new Response(saved, { headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "public, max-age=60" } });
  },

  async scheduled(event, env, ctx) {
    if (!env.DISCORD_WEBHOOK || !env.STATE) return; // alerts not set up
    ctx.waitUntil(Promise.allSettled([checkServers(env), checkNews(env)]));
  },
};
