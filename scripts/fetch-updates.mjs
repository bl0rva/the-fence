// Fetches ROB RUN news from Steam and writes public/data/updates.json.
// Run by the scheduled GitHub Action, or by hand: node scripts/fetch-updates.mjs
import fs from "node:fs";
import { NEWS_URL, toUpdates } from "../shared/steam-news.mjs";

// NEWS_FILE lets you feed a saved Steam response instead of fetching.
let json;
if (process.env.NEWS_FILE) json = JSON.parse(fs.readFileSync(process.env.NEWS_FILE, "utf8"));
else {
  const res = await fetch(NEWS_URL, { headers: { "User-Agent": "the-fence-fan-site" } });
  if (!res.ok) throw new Error(`Steam answered ${res.status}`);
  json = await res.json();
}
const out = toUpdates(json);
fs.writeFileSync(new URL("../public/data/updates.json", import.meta.url), JSON.stringify(out, null, 1));
console.log(`wrote ${out.posts.length} posts`);
