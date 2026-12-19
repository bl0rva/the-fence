// The Fence: server-list relay for Cloudflare Workers (free plan).
// Gets robrunserverlist.com at most once a minute, keeps only NA Veterans,
// and lets the site read it from the browser.
const SOURCE = "https://robrunserverlist.com/api/servers";
const SITE = "https://bl0rva.github.io";
const CORS = { "Access-Control-Allow-Origin": SITE, "Access-Control-Allow-Methods": "GET", Vary: "Origin" };

let saved = null; // last answer
let savedAt = 0;

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });

    if (!saved || Date.now() - savedAt > 60_000) {
      try {
        const up = await fetch(SOURCE, { headers: { Accept: "application/json", "User-Agent": "the-fence-fan-site" } });
        if (up.ok) {
          const json = await up.json();
          const na = (json.regions || [])
            .filter((r) => r.id === "na")
            .map((r) => ({ ...r, types: { veterans: r.types && r.types.veterans } }));
          saved = JSON.stringify({ ok: true, updatedAt: json.updatedAt, regions: na });
          savedAt = Date.now();
        }
      } catch {
        // keep serving the last good answer
      }
    }
    if (!saved) return new Response('{"ok":false}', { status: 502, headers: { ...CORS, "Content-Type": "application/json" } });
    return new Response(saved, { headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "public, max-age=60" } });
  },
};
