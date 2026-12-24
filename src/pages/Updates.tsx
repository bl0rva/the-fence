import { useEffect, useState } from "react";
import { dataUrl } from "../data";
import { onOldSite } from "../move";
import { useLocal } from "../store";
import { Icon } from "../Icons";

interface Post {
  title: string;
  date: number; // unix seconds
  url: string;
  summary: string;
  tags: string[];
}
interface Feed {
  fetched: string;
  source: string;
  posts: Post[];
}

const TAGS = ["Patch", "Hotfix", "Event", "Servers", "Launch", "News"];

/** Live on thefence.vip (functions/api/updates.js); otherwise the copy saved with the site. */
async function loadUpdates(): Promise<Feed> {
  if (!onOldSite) {
    try {
      const res = await fetch("/api/updates");
      if (res.ok) return await res.json();
    } catch {
      /* use the saved copy */
    }
  }
  const res = await fetch(dataUrl("updates.json"));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export default function UpdatesPage() {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [failed, setFailed] = useState(false);
  const [tag, setTag] = useLocal("fence.upd.tag", "All");
  useEffect(() => {
    loadUpdates().then(setFeed, () => setFailed(true));
  }, []);

  const posts = (feed?.posts ?? []).filter((p) => tag === "All" || p.tags.includes(tag));
  return (
    <section className="panel updates">
      <div className="col-head">
        <div>
          <h1 className="title">Updates</h1>
          <p className="sub">ROB RUN patch notes and news from Kefir's official Steam page.</p>
        </div>
        <div className="chips">
          {["All", ...TAGS].map((t) => (
            <button key={t} className={tag === t ? "chip on" : "chip"} onClick={() => setTag(t)}>
              {t}
            </button>
          ))}
        </div>
      </div>
      {failed && <p className="muted">The update feed isn't available yet.</p>}
      {!feed && !failed && <p className="muted">Loading…</p>}
      <div className="feed">
        {posts.map((p) => (
          <article key={p.url} className="post">
            <div className="post-date">
              <strong>{new Date(p.date * 1000).toLocaleDateString(undefined, { day: "numeric" })}</strong>
              <span>{new Date(p.date * 1000).toLocaleDateString(undefined, { month: "short", year: "numeric" })}</span>
            </div>
            <div className="post-body">
              <div className="post-tags">
                {p.tags.map((t) => (
                  <span key={t} className={`ptag ${t.toLowerCase()}`}>
                    {t}
                  </span>
                ))}
              </div>
              <h3>{p.title}</h3>
              <p>{p.summary}</p>
              <a href={p.url} target="_blank" rel="noreferrer">
                Read the full post <Icon name="link" size={14} />
              </a>
            </div>
          </article>
        ))}
      </div>
      {feed && (
        <p className="legend muted">
          From {feed.source}, fetched {new Date(feed.fetched).toLocaleString()}.
        </p>
      )}
    </section>
  );
}
