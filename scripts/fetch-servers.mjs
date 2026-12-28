// Fetches ROB RUN's live server list (shared/servers.mjs says from where) and writes
// public/data/servers.json with just the NA Veterans servers.
// Keep it polite: run it every few minutes at most, never in a tight loop.
// SERVERS_FILE lets you feed a saved /api/servers answer instead of fetching.
import fs from "node:fs";
import { naVeterans } from "../shared/servers.mjs";

const REGION = "na";
const TYPE = "veterans";

const json = process.env.SERVERS_FILE
  ? JSON.parse(fs.readFileSync(process.env.SERVERS_FILE, "utf8"))
  : await naVeterans(async (url) => {
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "the-fence-fan-site" },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    });
const region = json.regions.find((r) => r.id === REGION);
const block = region?.types?.[TYPE];
if (!block?.servers?.length) throw new Error(`No ${REGION}/${TYPE} servers in the answer`);

const out = {
  region: REGION,
  type: TYPE,
  updatedAt: block.fetchedAt ?? json.updatedAt ?? Date.now(),
  nextScheduledTs: block.nextScheduledTs ?? region.nextScheduledTs ?? null,
  servers: (block.servers ?? [])
    .map((s) => ({
      id: s.id,
      name: s.name,
      occupancy: Math.max(0, Math.min(2, Number(s.occupancy) || 0)),
      startTs: s.startTs,
      scheduled: !!s.scheduled,
    }))
    .sort((a, b) => b.startTs - a.startTs),
  closed: (block.closed ?? [])
    .slice(0, 15)
    .map((s) => ({ id: s.id, name: s.name, startTs: s.startTs, lastSeen: s.lastSeen })),
};
fs.writeFileSync(new URL("../public/data/servers.json", import.meta.url), JSON.stringify(out, null, 1));
console.log(`wrote ${out.servers.length} ${REGION}/${TYPE} servers from ${json.source ?? "file"}`);
