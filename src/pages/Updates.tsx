import { useEffect, useRef, useState } from "react";
import { useLocal } from "../store";
import { Icon } from "../Icons";
import { SteamText } from "../SteamText";
import { loadUpdates, postLink, type Post, type UpdateFeed } from "../updates";

const TAGS = ["Patch", "Hotfix", "Event", "Servers", "Launch", "News"];
const MORE = 6;

const openId = () => /^#updates\/(\w+)$/.exec(location.hash)?.[1] ?? null;
const day = (p: Post, o: Intl.DateTimeFormatOptions) => new Date(p.date * 1000).toLocaleDateString(undefined, o);

/** The list of updates, or the one named in the address (#updates/<id>). */
export default function UpdatesPage() {
  const [feed, setFeed] = useState<UpdateFeed | null>(null);
  const [failed, setFailed] = useState(false);
  const [id, setId] = useState(openId);
  const lastRead = useRef(id);
  useEffect(() => {
    loadUpdates().then(setFeed, () => setFailed(true));
  }, []);
  useEffect(() => {
    const onHash = () => setId(openId());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  // A post opens at its top; going back to the list returns to the post you read.
  useEffect(() => {
    if (id) window.scrollTo(0, 0);
    else if (lastRead.current) document.getElementById(`post-${lastRead.current}`)?.scrollIntoView({ block: "center" });
    lastRead.current = id;
  }, [id]);

  if (!id) return <List feed={feed} failed={failed} />;
  const post = feed?.posts.find((p) => p.id === id);
  if (feed && post) return <Reader key={id} post={post} posts={feed.posts} />;
  return (
    <section className="panel updates">
      <Back />
      <p className="muted">{failed ? "The update feed isn't available right now." : feed ? "This update isn't in the list any more." : "Loading…"}</p>
    </section>
  );
}

function Tags({ post }: { post: Post }) {
  return (
    <>
      {post.tags.map((t) => (
        <span key={t} className={`ptag ${t.toLowerCase()}`}>
          {t}
        </span>
      ))}
    </>
  );
}

const Back = () => (
  <a className="read-back" href="#updates">
    ‹ All updates
  </a>
);

function Reader({ post, posts }: { post: Post; posts: Post[] }) {
  // the posts around this one, newest first
  const at = posts.indexOf(post);
  const from = Math.max(0, Math.min(at - MORE / 2, posts.length - MORE - 1));
  const more = posts.slice(from, from + MORE + 1).filter((p) => p !== post);
  return (
    <div className="reader">
      <article className="panel updates read">
        <div className="read-bar">
          <Back />
          <a className="read-steam" href={post.url} target="_blank" rel="noreferrer">
            View on Steam <Icon name="link" size={16} />
          </a>
        </div>
        <header>
          <div className="post-tags">
            <Tags post={post} />
          </div>
          <h1 className="title">{post.title}</h1>
          <p className="sub">{day(post, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</p>
        </header>
        {post.body ? <SteamText text={post.body} /> : <p>{post.summary}</p>}
      </article>
      <aside className="panel read-more">
        <h2 className="h2">More updates</h2>
        {more.map((p) => (
          <a key={p.url} {...postLink(p)}>
            <span className="post-tags">
              <Tags post={p} />
              <small>{day(p, { month: "short", day: "numeric" })}</small>
            </span>
            <b>{p.title}</b>
            <span className="read-peek">{p.summary}</span>
          </a>
        ))}
      </aside>
    </div>
  );
}

function List({ feed, failed }: { feed: UpdateFeed | null; failed: boolean }) {
  const [tag, setTag] = useLocal("fence.upd.tag", "All");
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
        {posts.map((p) => {
          const link = postLink(p);
          return (
            <a key={p.url} id={`post-${p.id}`} className="post" {...link}>
              <div className="post-date">
                <strong>{day(p, { day: "numeric" })}</strong>
                <span>{day(p, { month: "short", year: "numeric" })}</span>
              </div>
              <div className="post-body">
                <div className="post-tags">
                  <Tags post={p} />
                </div>
                <h3>{p.title}</h3>
                <p>{p.summary}</p>
                <span className="post-go">{link.href === p.url ? "Read on Steam" : "Read update"}</span>
              </div>
            </a>
          );
        })}
      </div>
      {feed && (
        <p className="legend muted">
          From {feed.source}, fetched {new Date(feed.fetched).toLocaleString()}.
        </p>
      )}
    </section>
  );
}
