import { useEffect, useState, type CSSProperties } from "react";
import { dataUrl } from "../data";
import { Icon } from "../Icons";
import { HOUR, REFRESH, WIPE, fmt, loadFeed, wipeAt, type Feed, type Server } from "../servers";
import { useLocal, useNow } from "../store";
import { loadUpdates, type Post } from "../updates";

const DAY = 24 * HOUR;
const MAP = { "--map": `url("${new URL(dataUrl("maps/home.webp"), document.baseURI)}")` } as CSSProperties;

/** What the site opens on: your server's wipe countdown, then the latest updates. */
export default function HomePage() {
  return (
    <div className="home">
      <Wipe />
      <Latest />
    </div>
  );
}

function Wipe() {
  const [pinned] = useLocal<number | null>("fence.pinnedServer", null);
  const [feed, setFeed] = useState<Feed | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (pinned == null) return;
    let stop = false;
    const load = () =>
      loadFeed().then(
        (f) => {
          if (stop) return;
          setFeed(f);
          setFailed(false);
        },
        () => !stop && setFailed(true),
      );
    load();
    const t = setInterval(load, REFRESH);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [pinned]);

  const server = feed?.servers.find((s) => s.id === pinned);
  if (server) return <Countdown s={server} />;

  if (pinned != null && !feed) {
    return (
      <section className="home-wipe home-ask" style={MAP}>
        <p>{failed ? "Couldn't load the server list. Retrying every minute." : "Loading your server…"}</p>
      </section>
    );
  }
  const closed = feed?.closed.find((c) => c.id === pinned);
  if (pinned != null && feed?.backup && !closed) {
    // The backup can be older than the server, so missing from it doesn't mean closed.
    return (
      <section className="home-wipe home-ask" style={MAP}>
        <p>The live server list is down and your server isn't in the backup. Retrying every minute.</p>
      </section>
    );
  }
  return (
    <section className="home-wipe home-ask" style={MAP}>
      <h1>{pinned == null ? "Which server are you on?" : closed ? `${closed.name} has closed` : "Your server has closed"}</h1>
      <p>{pinned == null ? "Pin it once and its wipe countdown stays here." : "Pin your new server to see its wipe countdown here."}</p>
      <a className="primary" href="#servers">
        <Icon name="servers" /> Pick your server
      </a>
    </section>
  );
}

function Countdown({ s }: { s: Server }) {
  const now = useNow(1000);
  const at = wipeAt(s, now);
  const left = at - now;
  const start = at - WIPE;
  const today = Math.min(6, Math.floor((now - start) / DAY));
  const d = Math.floor(left / DAY), h = Math.floor((left % DAY) / HOUR), m = Math.floor((left % HOUR) / 60_000), sec = Math.floor((left % 60_000) / 1000);
  const parts: [number, string][] = d ? [[d, "d"], [h, "h"], [m, "m"]] : h ? [[h, "h"], [m, "m"]] : [[m, "m"], [sec, "s"]];
  return (
    <a className={left < DAY ? "home-wipe soon" : "home-wipe"} href="#servers" style={MAP}>
      <span className="home-server">{s.name} wipes in</span>
      <strong className="home-clock">
        {parts.map(([n, unit], i) => (
          <span key={unit}>
            {i ? String(n).padStart(2, "0") : n}
            <i>{unit}</i>
          </span>
        ))}
      </strong>
      <span className="home-when">{fmt(at)}</span>
      <span className="home-week" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className={i === today ? "now" : ""}>
            <i>
              <b style={{ width: `${Math.max(0, Math.min(1, (now - start) / DAY - i)) * 100}%` }} />
            </i>
            {i === today ? "Now" : new Date(start + i * DAY).toLocaleDateString(undefined, { weekday: "short" })}
          </span>
        ))}
      </span>
    </a>
  );
}

function Latest() {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stop = false;
    loadUpdates().then(
      (f) => !stop && setPosts(f.posts.slice(0, 4)),
      () => !stop && setFailed(true),
    );
    return () => {
      stop = true;
    };
  }, []);
  return (
    <section className="panel home-updates">
      <div className="home-head">
        <h2 className="h2">Updates</h2>
        <a href="#updates">All updates</a>
      </div>
      {failed && <p className="muted">The update feed isn't available right now.</p>}
      {!posts && !failed && <p className="muted">Loading…</p>}
      <div className="home-posts">
        {posts?.map((p) => (
          <a key={p.url} href={p.url} target="_blank" rel="noreferrer">
            <span className="post-tags">
              {p.tags.map((t) => (
                <span key={t} className={`ptag ${t.toLowerCase()}`}>
                  {t}
                </span>
              ))}
              <small>{new Date(p.date * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</small>
            </span>
            <p>
              {/* most posts are just called "Update" or "Hotfix", which the tag already says */}
              {!/^(update|hotfix)$/i.test(p.title.trim()) && <b>{p.title} </b>}
              {p.summary}
            </p>
          </a>
        ))}
      </div>
    </section>
  );
}
