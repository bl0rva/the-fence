import { dataUrl } from "./data";
import { onOldSite } from "./move";

export const HOUR = 3_600_000;
export const WIPE = 168 * HOUR;
export const NEW_FOR = 3 * HOUR;
export const REFRESH = 60_000;
const STALE = 2 * HOUR;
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
}

// Live from robrunserverlist.com through our relay (it asks them at most once a minute):
// functions/api/servers.js on thefence.vip, the separate worker on the old GitHub address.
// If the relay is down, the copy in data/servers.json, unless it's too old to be true.
const RELAY = onOldSite ? "https://the-fence-servers.bl0rva.workers.dev/" : "/api/servers";
function toFeed(json: any): Feed | null {
  const region = json?.regions?.find((r: { id: string }) => r.id === "na");
  const block = region?.types?.veterans;
  if (!block) return null;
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
export async function loadFeed(): Promise<Feed> {
  try {
    const res = await fetch(RELAY, { cache: "no-store" });
    const feed = res.ok ? toFeed(await res.json()) : null;
    if (feed) return feed;
  } catch {
    /* relay down: use the saved copy */
  }
  const res = await fetch(`${dataUrl("servers.json")}?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const saved = (await res.json()) as Feed;
  if (Date.now() - saved.updatedAt > STALE) throw new Error("the live list is down");
  return saved;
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
