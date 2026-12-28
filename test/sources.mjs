// Which site the server list comes from when one is down, stuck or incomplete. Run: node test/sources.mjs
// LIVE=1 also checks that the two real sites agree.
import assert from "node:assert/strict";
import { naVeterans } from "../shared/servers.mjs";
const now = Date.now(), MIN = 60_000;
const servers = Array.from({ length: 62 }, (_, i) => ({ id: i + 1, name: `S${i + 1}`, occupancy: 1, startTs: now - i * 60 * MIN }));
const meta = (age, { lose, pages = 3 } = {}) => (url) => {
  const page = Number(new URL(url).searchParams.get("page") ?? 1);
  if (page === lose) throw new Error("HTTP 429");
  return { type: "veterans", total: 62, pages, page, region: { id: "na", fetchedAt: now - age * MIN, closed: [] }, servers: servers.slice((page - 1) * 25, page * 25) };
};
const list = (age, rows = servers) => () => ({ updatedAt: now, regions: [{ id: "na", types: { veterans: { fetchedAt: now - age * MIN, servers: rows, closed: [] } } }] });
const down = () => { throw new Error("HTTP 502"); };
const cases = [
  ["both up", meta(1), list(1), "metaforge"],
  ["MetaForge down", down, list(1), "robrunserverlist"],
  ["MetaForge loses a page", meta(1, { lose: 2 }), list(1), "robrunserverlist"],
  ["MetaForge says too few pages", meta(1, { pages: 1 }), list(1), "robrunserverlist"],
  ["MetaForge stuck", meta(90), list(1), "robrunserverlist"],
  ["MetaForge changed shape", () => ({}), list(1), "robrunserverlist"],
  ["backup down", meta(1), down, "metaforge"],
  ["MetaForge stuck, backup down", meta(90), down, "metaforge"],
  ["both stuck", meta(90), list(60), "robrunserverlist"],
  ["both down", down, down, null],
  ["MetaForge down, backup empty", down, list(1, []), null],
];
for (const [name, a, b, want] of cases) {
  const got = naVeterans(async (url) => (url.includes("metaforge") ? a : b)(url));
  if (!want) await assert.rejects(got, name);
  else {
    const r = await got;
    assert.equal(r.source, want, name);
    assert.equal(r.regions[0].types.veterans.servers.length, 62, name);
  }
  console.log("ok", name);
}
if (process.env.LIVE) {
  const real = async (url) => (await fetch(url, { headers: { "User-Agent": "the-fence-fan-site" } })).json();
  const rows = async (get) => new Map((await naVeterans(get)).regions[0].types.veterans.servers.map((s) => [s.id, `${s.name} ${s.startTs}`]));
  const m = await rows(real);
  const r = await rows(async (url) => (url.includes("metaforge") ? down() : real(url)));
  const differ = [...new Set([...m.keys(), ...r.keys()])].filter((id) => m.get(id) !== r.get(id));
  console.log(`live: MetaForge ${m.size}, robrunserverlist ${r.size}, different: ${differ.length}`, differ.map((id) => [id, m.get(id), r.get(id)]));
}
