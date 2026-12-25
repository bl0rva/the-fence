import { useEffect, useMemo, useRef, useState } from "react";
import { dataUrl } from "../data";
import { Icon } from "../Icons";
import { onOldSite } from "../move";
import { countdown, useLocal, useNow } from "../store";
import { usePhone } from "../usePhone";

const HOUR = 3_600_000;
const WIPE = 168 * HOUR;
const NEW_FOR = 3 * HOUR;
const REFRESH = 60_000;
const STALE = 2 * HOUR;
const POP = ["Low", "Medium", "High"];

interface Server {
  id: number;
  name: string;
  occupancy: number;
  startTs: number;
  scheduled: boolean;
}
interface Feed {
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
async function loadFeed(): Promise<Feed> {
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

const fmt = (t: number) =>
  new Date(t).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** "Open for" in hours and minutes, like the server browser. */
function age(ms: number) {
  const h = Math.floor(ms / HOUR);
  const m = Math.floor((ms % HOUR) / 60_000);
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h ${m}m`;
}

/** The same for the phone's server cards: "12m old". */
const ageOld = (ms: number) => `${ms < HOUR ? `${Math.max(0, Math.floor(ms / 60_000))}m` : age(ms)} old`;

/** Next wipe after now: every 168 h from the server's opening. */
const wipeAt = (s: Server, now: number) => s.startTs + Math.max(1, Math.ceil((now - s.startTs) / WIPE)) * WIPE;

/** Scheduled NA opening is daily at 01:00 UTC; the feed gives the exact time when it knows it. */
function nextOpening(feed: Feed | null, now: number) {
  if (feed?.nextScheduledTs && feed.nextScheduledTs > now) return feed.nextScheduledTs;
  const d = new Date(now);
  let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 1);
  while (t <= now) t += 24 * HOUR;
  return t;
}

export default function ServersPage() {
  const now = useNow(1000);
  const phone = usePhone();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [error, setError] = useState("");
  const [pinned, setPinned] = useLocal<number | null>("fence.pinnedServer", null);
  const [alerts, setAlerts] = useLocal("fence.serverAlerts", false);
  const [seen, setSeen] = useLocal<number[]>("fence.seenServers", []);
  const [query, setQuery] = useLocal("fence.srv.query", "");
  const [fresh, setFresh] = useState<Server[]>([]);
  const lastIds = useRef<Set<number> | null>(null);
  const alertsRef = useRef(alerts);
  alertsRef.current = alerts;

  // Load the list, then refresh it every minute while the page is open.
  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const next = await loadFeed();
        if (stop) return;
        setError("");
        setFeed(next);
        const prev = lastIds.current;
        if (prev) {
          const added = next.servers.filter((s) => !prev.has(s.id));
          if (added.length) {
            setFresh((f) => [...added, ...f].slice(0, 5));
            if (alertsRef.current && "Notification" in window && Notification.permission === "granted") {
              for (const s of added) new Notification("New ROB RUN server", { body: `${s.name} (#${s.id}) just opened in NA Veterans.` });
            }
          }
        }
        lastIds.current = new Set(next.servers.map((s) => s.id));
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : String(e));
      }
    };
    load();
    const t = setInterval(load, REFRESH);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);

  // Servers missing from your last visit count as new. The list you saw is remembered when you leave the tab.
  const [seenAtStart] = useState(() => new Set(seen));
  const firstVisit = seenAtStart.size === 0;
  const latestIds = useRef<number[]>([]);
  latestIds.current = feed?.servers.map((s) => s.id) ?? latestIds.current;
  useEffect(() => () => void (latestIds.current.length && setSeen(latestIds.current)), [setSeen]);

  const isNew = (s: Server) => now - s.startTs < NEW_FOR || (!firstVisit && !seenAtStart.has(s.id));
  const servers = useMemo(() => feed?.servers ?? [], [feed]);
  const q = query.trim().toLowerCase();
  const shown = servers.filter((s) => !q || s.name.toLowerCase().includes(q) || String(s.id).includes(q));
  const pin = servers.find((s) => s.id === pinned) ?? null;
  const pinClosed = pinned != null && feed && !pin ? feed.closed.find((c) => c.id === pinned) : undefined;
  const newest = servers[0];
  const opening = nextOpening(feed, now);
  const newCount = servers.filter(isNew).length;

  const toggleAlerts = async () => {
    if (alerts) return setAlerts(false);
    if ("Notification" in window && Notification.permission === "default") {
      try {
        await Notification.requestPermission();
      } catch {
        /* blocked here: the banner still works */
      }
    }
    setAlerts(true);
  };
  const canNotify = "Notification" in window && Notification.permission === "granted";

  return (
    <div className="servers">
      <section className="panel">
        <div className="srv-head">
          <div>
            <h1 className="title">Servers</h1>
            <p className="sub">
              North America · Veterans.
            </p>
          </div>
          <button className={alerts ? "alert-btn on" : "alert-btn"} onClick={toggleAlerts}>
            <Icon name="megaphone" size={18} /> {alerts ? "Alerts on" : "Alert me on new servers"}
          </button>
        </div>
        {alerts && !canNotify && (
          <p className="hint">Your browser hasn't allowed notifications here, so new servers show as a banner on this page instead.</p>
        )}
        {error && <p className="hint err">Couldn't load the server list ({error}). Retrying every minute.</p>}

        <div className="srv-stats">
          <div className="region">
            <span className="region-tag">NA</span>
            <div>
              <small>Next scheduled server</small>
              <strong className="big">{countdown(opening - now)}</strong>
              <small>{fmt(opening)} your time · extra servers open when others fill up</small>
            </div>
          </div>
          <div className="region">
            <Icon name="servers" size={28} />
            <div>
              <small>Open servers</small>
              <strong className="big">{servers.length || "–"}</strong>
              <small>
                {newCount ? `${newCount} new` : "no new servers"} · list updated {feed ? age(Math.max(0, now - feed.updatedAt)) : "–"} ago
              </small>
            </div>
          </div>
          <div className="region">
            <Icon name="clock" size={28} />
            <div>
              <small>Newest server</small>
              <strong className="big">{newest ? newest.name : "–"}</strong>
              <small>{newest ? `#${newest.id} · opened ${age(now - newest.startTs)} ago` : ""}</small>
            </div>
          </div>
        </div>

        {fresh.length > 0 && (
          <div className="fresh-banner">
            <strong>New server{fresh.length > 1 ? "s" : ""}:</strong> {fresh.map((s) => `${s.name} (#${s.id})`).join(", ")}
            <button className="link-btn" onClick={() => setFresh([])}>
              dismiss
            </button>
          </div>
        )}
      </section>

      <section className="panel">
        <h2 className="h2">Your server</h2>
        {pin ? (
          <PinnedCard s={pin} now={now} onUnpin={() => setPinned(null)} />
        ) : pinClosed ? (
          <p className="sub">
            {pinClosed.name} (#{pinClosed.id}) has closed (last seen {fmt(pinClosed.lastSeen)}). Pin your new server from the list below.{" "}
            <button className="link-btn" onClick={() => setPinned(null)}>
              clear
            </button>
          </p>
        ) : (
          <p className="sub">Click the ☆ next to your server in the list to pin it here with its wipe countdown.</p>
        )}
      </section>

      <section className="panel">
        <div className="srv-head">
          <h2 className="h2">All NA Veterans servers</h2>
          <label className="search">
            <Icon name="search" />
            <input type="search" placeholder="Find a server by name or ID…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        <div className="table-wrap">
          <table className="srv-table">
            <thead>
              <tr>
                <th aria-label="Pin" />
                <th>ID</th>
                <th>Server</th>
                <th>Population</th>
                <th>Open for</th>
                <th>Wipe in</th>
                <th>Opened (your time)</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => {
                const left = wipeAt(s, now) - now;
                const on = s.id === pinned;
                return (
                  <tr key={s.id} className={on ? "pinned" : ""}>
                    <td>
                      <button
                        className={on ? "star on" : "star"}
                        onClick={() => setPinned(on ? null : s.id)}
                        aria-label={on ? `Unpin ${s.name}` : `Pin ${s.name}`}
                        title={on ? "Unpin" : "Pin as your server"}
                      >
                        {on ? "★" : "☆"}
                      </button>
                    </td>
                    <td className="mono">{s.id}</td>
                    <td>
                      {s.name}
                      {isNew(s) && <span className="new-tag">NEW</span>}
                      {s.scheduled && (
                        <span className="sched-tag" title="Opened at the daily scheduled time">
                          scheduled
                        </span>
                      )}
                    </td>
                    <td>
                      <span className={`pop pop-${s.occupancy}`}>
                        <i />
                        {POP[s.occupancy]}
                      </span>
                    </td>
                    <td className={isNew(s) ? "mono age-new" : "mono"}>{phone ? ageOld(now - s.startTs) : age(now - s.startTs)}</td>
                    <td className={left < 24 * HOUR ? "mono soon" : "mono"}>{countdown(left)}</td>
                    <td>{fmt(s.startTs)}</td>
                  </tr>
                );
              })}
              {!shown.length && (
                <tr>
                  <td colSpan={7} className="sub">
                    {feed ? "No servers match." : "Loading…"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="hint">
          Every server wipes 168 hours (7 days) after it opens. Server list by{" "}
          <a href="https://robrunserverlist.com/" target="_blank" rel="noreferrer">
            robrunserverlist.com
          </a>
          .
        </p>
      </section>
    </div>
  );
}

function PinnedCard({ s, now, onUnpin }: { s: Server; now: number; onUnpin: () => void }) {
  const at = wipeAt(s, now);
  const left = at - now;
  const done = Math.min(1, (now - (at - WIPE)) / WIPE);
  return (
    <div className={left < 24 * HOUR ? "srv pinned-card soon" : "srv pinned-card"}>
      <span className="region-tag">★</span>
      <div className="srv-main">
        <strong className="big">
          {s.name} <span className="mono muted">#{s.id}</span>
        </strong>
        <div className="meter">
          <i style={{ width: `${done * 100}%` }} />
        </div>
        <small>
          Open for {age(now - s.startTs)} · {POP[s.occupancy]} population · wipes {fmt(at)}
        </small>
      </div>
      <div className="srv-count">
        <small>Wipe in</small>
        <strong>{countdown(left)}</strong>
        <button className="link-btn" onClick={onUnpin}>
          unpin
        </button>
      </div>
    </div>
  );
}
