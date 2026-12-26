import { dataUrl } from "./data";
import { onOldSite } from "./move";

export interface Post {
  title: string;
  date: number; // unix seconds
  url: string;
  summary: string;
  tags: string[];
}
export interface UpdateFeed {
  fetched: string;
  source: string;
  posts: Post[];
}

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
