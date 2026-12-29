import { dataUrl } from "./data";
import { onOldSite } from "./move";

export interface Post {
  id?: string; // id and body are missing from feeds saved before posts could be read here
  title: string;
  date: number; // unix seconds
  url: string;
  summary: string;
  tags: string[];
  body?: string; // Steam's markup, see SteamText.tsx
}
export interface UpdateFeed {
  fetched: string;
  source: string;
  posts: Post[];
}

/** Where a post opens: on this site, or on Steam when the feed didn't bring its text. */
export const postLink = (p: Post) => (p.id && p.body ? { href: `#updates/${p.id}` } : { href: p.url, target: "_blank", rel: "noreferrer" });

/** Live on thefence.vip (functions/api/updates.js); otherwise the copy saved with the site. */
export async function loadUpdates(): Promise<UpdateFeed> {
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
