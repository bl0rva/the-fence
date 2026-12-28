// The NA Veterans server list, shared by functions/api/servers.js and scripts/fetch-servers.mjs.
// MetaForge first (free to use with a link in our footer, 20 requests a minute), then
// robrunserverlist.com (used with the owner's OK). getJson fetches a URL and throws if it fails.
const METAFORGE = "https://api.metaforge.app/rob-run/servers?region=na&type=veterans";
const ROBRUNSERVERLIST = "https://robrunserverlist.com/api/servers";
const STUCK = 30 * 60_000; // a list this old means the site stopped updating: try the next one

async function metaforge(getJson) {
  const first = await getJson(METAFORGE); // 25 servers a page
  const pages = Math.min(first.pages ?? 1, 10);
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => getJson(`${METAFORGE}&page=${i + 2}`)));
  const all = [first, ...rest];
  if (all.some((p) => p.region?.id !== "na" || p.type !== "veterans" || !Array.isArray(p.servers))) throw new Error("unexpected answer");
  const servers = [...new Map(all.flatMap((p) => p.servers).map((s) => [s.id, s])).values()];
  // A server can slip between pages while they load, but a real gap means a page is missing.
  if (servers.length < (first.total ?? 0) - 2) throw new Error(`only ${servers.length} of ${first.total} servers`);
  return { ...first.region, fetchedAt: first.region.fetchedAt ?? first.updatedAt, servers };
}

async function robrunserverlist(getJson) {
  const json = await getJson(ROBRUNSERVERLIST);
  const na = json.regions?.find((r) => r.id === "na");
  const block = na?.types?.veterans;
  if (!block) throw new Error("no NA Veterans servers in the answer");
  return { ...block, fetchedAt: block.fetchedAt ?? json.updatedAt, nextScheduledTs: block.nextScheduledTs ?? na.nextScheduledTs };
}

const SOURCES = { metaforge, robrunserverlist };

export async function naVeterans(getJson) {
  let stuck = null;
  const problems = [];
  for (const [name, load] of Object.entries(SOURCES)) {
    try {
      const { fetchedAt, nextScheduledTs, servers, closed } = await load(getJson);
      if (!servers?.length) throw new Error("no servers");
      const answer = { ok: true, source: name, updatedAt: fetchedAt, regions: [{ id: "na", types: { veterans: { fetchedAt, nextScheduledTs, servers, closed } } }] };
      if (Date.now() - fetchedAt < STUCK) return answer;
      problems.push(`${name}: stuck`);
      if (!stuck || fetchedAt > stuck.updatedAt) stuck = answer;
    } catch (e) {
      problems.push(`${name}: ${e.message}`);
    }
  }
  console.log("server list", problems.join("; "));
  if (stuck) return stuck; // the site marks it as a backup
  throw new Error(problems.join("; "));
}
