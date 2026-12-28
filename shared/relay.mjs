// JSON relay for the Cloudflare Pages Functions in functions/api.
// Asks the source at most once per maxAge seconds from each Cloudflare location, and keeps
// serving the last good answer while the source is down (retrying once a minute). That answer
// is also kept in Cloudflare's cache, so a copy of this function that just started has it too.
const RETRY = 60_000;
const TIMEOUT = 4_000;
const KEEP = 24 * 3600; // seconds

/** load(getJson) fetches what it needs with getJson and returns the answer to serve. */
export function relay(maxAge, load) {
  const getJson = async (url) => {
    const up = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "the-fence-fan-site" },
      signal: AbortSignal.timeout(TIMEOUT),
      cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": maxAge, "300-599": 0 } },
    });
    if (!up.ok) throw new Error(`HTTP ${up.status}`);
    return up.json();
  };
  let saved = null;
  let nextTry = 0;
  return async (context) => {
    const key = new URL("?last-good", context.request.url).href;
    if (Date.now() >= nextTry) {
      nextTry = Date.now() + RETRY;
      try {
        saved = JSON.stringify(await load(getJson));
        nextTry = Date.now() + maxAge * 1000;
        const keep = new Response(saved, { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${KEEP}` } });
        context.waitUntil(caches.default.put(key, keep).catch((e) => console.log("relay cache", String(e))));
      } catch (e) {
        console.log("relay", key, String(e));
      }
    }
    if (!saved) saved = await caches.default.match(key).then((r) => r?.text() ?? null, () => null);
    if (!saved) return new Response('{"ok":false}', { status: 502, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    return new Response(saved, { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=60" } });
  };
}
