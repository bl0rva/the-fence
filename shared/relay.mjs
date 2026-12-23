// JSON relay for the Cloudflare Pages Functions in functions/api.
// Asks the source at most once per maxAge seconds from each Cloudflare location, and keeps
// serving the last good answer while the source is down (retrying once a minute).
const RETRY = 60_000;

export function relay(url, maxAge, shape) {
  let saved = null;
  let nextTry = 0;
  return async () => {
    if (Date.now() >= nextTry) {
      nextTry = Date.now() + RETRY;
      try {
        const up = await fetch(url, {
          headers: { Accept: "application/json", "User-Agent": "the-fence-fan-site" },
          cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": maxAge, "300-599": 0 } },
        });
        if (!up.ok) throw new Error(`HTTP ${up.status}`);
        saved = JSON.stringify(shape(await up.json()));
        nextTry = Date.now() + maxAge * 1000;
      } catch (e) {
        console.log("relay", url, String(e));
      }
    }
    if (!saved) return new Response('{"ok":false}', { status: 502, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    return new Response(saved, { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=60" } });
  };
}
