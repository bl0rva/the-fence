import { onOldSite } from "./move";

export const HOUR = 3_600_000;
export const WIPE = 168 * HOUR;
export const NEW_FOR = 3 * HOUR;
export const REFRESH = 60_000;
const STALE = 30 * 60_000; // older than this and the list counts as a backup
const TOO_OLD = 72 * HOUR; // by then too many of its servers have closed
const TIMEOUT = 15_000; // time for the relay to try both of its sources
export const POP = ["Low", "Medium", "High"];

export interface Server {
  id: number;
  name: string;
  occupancy: number;
  startTs: number;
  scheduled: boolean;
}
export interface Feed {
  region: string;
  type: string;
  updatedAt: number;
  nextScheduledTs: number | null;
  servers: Server[];
  closed: { id: number; name: string; startTs: number; lastSeen: number }[];
  /** The live list is down and this is an older copy. */
  backup?: boolean;
}

// Live from MetaForge, or robrunserverlist.com when that fails, through our relay (it asks at most once a minute):
// functions/api/servers.js on thefence.vip, the separate worker on the old GitHub address.
// If that's down or stuck on an old answer, the newest of: that answer, the last list this
// browser loaded, and the copy the GitHub site saves each time it rebuilds (every few hours).
const RELAY = onOldSite ? "https://the-fence-servers.bl0rva.workers.dev/" : "/api/servers";
const SAVED_COPY = "https://bl0rva.github.io/the-fence/data/servers.json";
const LAST = "fence.lastServers";
function toFeed(json: any): Feed | null {
  const region = json?.regions?.find((r: { id: string }) => r.id === "na");
  const block = region?.types?.veterans;
  if (!block?.servers?.length) return null; // there are always servers, so an empty list is a fault
  return {
    region: "na",
    type: "veterans",
    updatedAt: block.fetchedAt ?? json.updatedAt ?? Date.now(),
    nextScheduledTs: block.nextScheduledTs ?? region.nextScheduledTs ?? null,
    servers: (block.servers ?? []).map((s: any) => ({
      id: s.id,
      name: s.name,
      occupancy: Math.max(0, Math.min(2, Number(s.occupancy) || 0)),
      startTs: s.startTs,
      scheduled: !!s.scheduled,
    })).sort((a: Server, b: Server) => b.startTs - a.startTs),
    closed: (block.closed ?? []).slice(0, 15).map((s: any) => ({ id: s.id, name: s.name, startTs: s.startTs, lastSeen: s.lastSeen })),
  };
}
async function getJson(url: string) {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
function lastLoaded(): Feed | null {
  try {
    return JSON.parse(localStorage.getItem(LAST) ?? "null");
  } catch {
    return null;
  }
}
export async function loadFeed(): Promise<Feed> {
  const live = await getJson(RELAY).then(toFeed).catch(() => null);
  if (live && Date.now() - live.updatedAt < STALE) {
    try {
      localStorage.setItem(LAST, JSON.stringify(live));
    } catch {
      /* storage full or blocked: there's still the GitHub copy */
    }
    return live;
  }
  const copy: Feed | null = await getJson(`${SAVED_COPY}?t=${Date.now()}`).catch(() => null);
  const [best] = [live, lastLoaded(), copy]
    .filter((f): f is Feed => !!f?.servers?.length && Array.isArray(f.closed) && Date.now() - f.updatedAt < TOO_OLD)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  if (!best) throw new Error("the live list and its backups are down");
  return { ...best, backup: true };
}

export const fmt = (t: number) =>
  new Date(t).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** "Open for" in hours and minutes, like the server browser. */
export function age(ms: number) {
  const h = Math.floor(ms / HOUR);
  const m = Math.floor((ms % HOUR) / 60_000);
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h ${m}m`;
}

/** The same for the phone's server cards: "12m old". */
export const ageOld = (ms: number) => `${ms < HOUR ? `${Math.max(0, Math.floor(ms / 60_000))}m` : age(ms)} old`;

/** Next wipe after now: every 168 h from the server's opening. */
export const wipeAt = (s: Server, now: number) => s.startTs + Math.max(1, Math.ceil((now - s.startTs) / WIPE)) * WIPE;

/** Scheduled NA opening is daily at 01:00 UTC; the feed gives the exact time when it knows it. */
export function nextOpening(feed: Feed | null, now: number) {
  if (feed?.nextScheduledTs && feed.nextScheduledTs > now) return feed.nextScheduledTs;
  const d = new Date(now);
  let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 1);
  while (t <= now) t += 24 * HOUR;
  return t;
}
