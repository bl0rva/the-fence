// Fetches ROB RUN's live server list from robrunserverlist.com (used with the owner's OK)
// and writes public/data/servers.json with just the NA Veterans servers.
// Keep it polite: run it every few minutes at most, never in a tight loop.
// SERVERS_FILE lets you feed a saved response instead of fetching.
import fs from "node:fs";

const REGION = "na";
const TYPE = "veterans";

let json;
if (process.env.SERVERS_FILE) json = JSON.parse(fs.readFileSync(process.env.SERVERS_FILE, "utf8"));
else {
  const res = await fetch("https://robrunserverlist.com/api/servers", {
    headers: { Accept: "application/json", "User-Agent": "the-fence-fan-site" },
  });
  if (!res.ok) throw new Error(`robrunserverlist.com answered ${res.status}`);
  json = await res.json();
}
if (!json.ok || !Array.isArray(json.regions)) throw new Error("Unexpected answer from robrunserverlist.com");

const region = json.regions.find((r) => r.id === REGION);
const block = region?.types?.[TYPE];
if (!block) throw new Error(`No ${REGION}/${TYPE} servers in the answer`);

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
console.log(`wrote ${out.servers.length} ${REGION}/${TYPE} servers`);
