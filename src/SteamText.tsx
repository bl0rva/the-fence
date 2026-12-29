import type { ReactNode } from "react";

// Draws a Steam announcement from Steam's markup ([p], [list], [img src="..."]).
// It builds React elements and never HTML, so nothing in a post can run on this site.

interface Tag {
  name: string;
  arg: string;
  kids: (Tag | string)[];
}

const IMAGES = "https://clan.akamai.steamstatic.com/images";
const KNOWN = "p|b|i|u|strike|h1|h2|h3|h4|h5|list|olist|\\*|url|img|previewyoutube|carousel|dynamiclink|quote|code|hr|table|tr|th|td|spoiler|noparse";
const TOKEN = new RegExp(`\\[(/?)(${KNOWN})((?:=|\\s)(?:"[^"]*"|[^\\]"])*)?\\]`, "gi");

function parse(src: string): Tag {
  const root: Tag = { name: "", arg: "", kids: [] };
  const open = [root];
  let at = 0;
  const text = (s: string) => s && open[open.length - 1].kids.push(s);
  for (const m of src.matchAll(TOKEN)) {
    text(src.slice(at, m.index));
    at = m.index + m[0].length;
    const name = m[2].toLowerCase();
    if (m[1]) {
      const i = open.findLastIndex((t) => t.name === name);
      if (i > 0) open.length = i;
      continue;
    }
    // older posts don't close their bullets
    if (name === "*") {
      const i = open.findLastIndex((t) => /^(\*|o?list)$/.test(t.name));
      if (i > 0 && open[i].name === "*") open.length = i;
    }
    const quoted = /"([^"]*)"/.exec(m[3] ?? "");
    const tag: Tag = { name, arg: quoted ? quoted[1] : (m[3] ?? "").replace(/^\s*=?\s*/, ""), kids: [] };
    open[open.length - 1].kids.push(tag);
    if (name !== "hr") open.push(tag);
  }
  text(src.slice(at));
  return root;
}

const plain = (t: Tag | string): string => (typeof t === "string" ? t : t.kids.map(plain).join(""));
const MEDIA = /^(img|previewyoutube|carousel|hr)$/;
const hasMedia = (t: Tag | string): boolean => typeof t !== "string" && (MEDIA.test(t.name) || t.kids.some(hasMedia));
const isEmpty = (t: Tag) => !plain(t).trim() && !hasMedia(t);
const web = (url: string) => (/^https?:\/\//i.test(url) ? url : undefined);

function Picture({ src }: { src: string }) {
  const url = web(src.trim().replace("{STEAM_CLAN_IMAGE}", IMAGES));
  return url ? <img src={url} alt="" loading="lazy" onError={(e) => (e.currentTarget.hidden = true)} /> : null;
}

const drawAll = (kids: Tag["kids"]): ReactNode[] => kids.map((k, i) => (typeof k === "string" ? k : <Draw key={i} t={k} />));

/** Paragraph text, without the line breaks Steam leaves at its edges; pictures stand on their own. */
function Paragraph({ kids }: { kids: Tag["kids"] }) {
  const out: ReactNode[] = [];
  let run: Tag["kids"] = [];
  const flush = () => {
    const [first] = run, last = run[run.length - 1];
    if (typeof first === "string") run[0] = first.trimStart();
    if (typeof last === "string") run[run.length - 1] = (run.length === 1 ? (run[0] as string) : last).trimEnd();
    if (run.some((k) => plain(k).trim())) out.push(<p key={out.length}>{drawAll(run)}</p>);
    run = [];
  };
  for (const k of kids) {
    if (hasMedia(k)) {
      flush();
      out.push(<Draw key={out.length} t={k as Tag} />);
    } else run.push(k);
  }
  flush();
  return <>{out}</>;
}

function Draw({ t }: { t: Tag }): ReactNode {
  const kids = drawAll(t.kids);
  switch (t.name) {
    case "p": {
      // a paragraph that is only bold text is a heading in all but name
      const real = t.kids.filter((k) => plain(k).trim());
      const only = real[0];
      if (real.length === 1 && typeof only === "object" && only.name === "b" && !hasMedia(t) && plain(only).length < 60) return <h4>{plain(only).trim()}</h4>;
      return <Paragraph kids={t.kids} />;
    }
    case "b":
      return <strong>{kids}</strong>;
    case "i":
      return <em>{kids}</em>;
    case "u":
      return <u>{kids}</u>;
    case "strike":
      return <s>{kids}</s>;
    case "h1":
    case "h2":
    case "h3":
      return isEmpty(t) ? null : hasMedia(t) ? <>{kids}</> : <h3>{plain(t).trim()}</h3>;
    case "h4":
    case "h5":
      return isEmpty(t) ? null : <h4>{plain(t).trim()}</h4>;
    case "list":
    case "olist": {
      const items = t.kids.filter((k): k is Tag => typeof k !== "string" && k.name === "*" && !isEmpty(k));
      const rows = items.map((k, i) => <li key={i}>{drawAll(k.kids)}</li>);
      return t.name === "list" ? <ul>{rows}</ul> : <ol>{rows}</ol>;
    }
    case "url": {
      const href = web(t.arg || plain(t));
      return href ? (
        <a href={href} target="_blank" rel="noreferrer">
          {kids}
        </a>
      ) : (
        <>{kids}</>
      );
    }
    case "img":
      return <Picture src={t.arg || plain(t)} />;
    case "previewyoutube": {
      const id = /^[\w-]{6,20}/.exec(t.arg)?.[0];
      return id ? (
        <iframe src={`https://www.youtube-nocookie.com/embed/${id}`} title="Video from this update" loading="lazy" allow="fullscreen; encrypted-media; picture-in-picture" />
      ) : null;
    }
    case "carousel":
      return <div className="st-pics">{kids}</div>;
    case "dynamiclink":
      return null; // a store card for ROB RUN itself
    case "quote":
      return <blockquote>{kids}</blockquote>;
    case "code":
      return <pre>{kids}</pre>;
    case "hr":
      return <hr />;
    case "table":
      return (
        <table>
          <tbody>{t.kids.map((k, i) => typeof k !== "string" && <Draw key={i} t={k} />)}</tbody>
        </table>
      );
    case "tr":
      return <tr>{t.kids.map((k, i) => typeof k !== "string" && <Draw key={i} t={k} />)}</tr>;
    case "th":
      return <th>{kids}</th>;
    case "td":
      return <td>{kids}</td>;
    default:
      return <>{kids}</>;
  }
}

const BLOCK = /^(p|h\d|o?list|img|previewyoutube|carousel|quote|code|hr|table|dynamiclink)$/;

export function SteamText({ text }: { text: string }) {
  // Words outside any [p] get paragraphs too, split where the post leaves a blank line.
  const out: ReactNode[] = [];
  let loose: Tag["kids"] = [];
  const flush = () => {
    if (loose.some((k) => plain(k).trim())) out.push(<Paragraph key={out.length} kids={loose} />);
    loose = [];
  };
  for (const k of parse(text).kids) {
    if (typeof k !== "string") {
      if (!BLOCK.test(k.name)) loose.push(k);
      else {
        flush();
        out.push(<Draw key={out.length} t={k} />);
      }
      continue;
    }
    k.split(/\n\s*\n/).forEach((s, i) => {
      if (i) flush();
      loose.push(s);
    });
  }
  flush();
  return <div className="steam-text">{out}</div>;
}
