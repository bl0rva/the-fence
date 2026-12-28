// /api/updates: ROB RUN's Steam announcements, at most 15 minutes old.
import { relay } from "../../shared/relay.mjs";
import { NEWS_URL, toUpdates } from "../../shared/steam-news.mjs";

export const onRequestGet = relay(15 * 60, async (getJson) => {
  const feed = toUpdates(await getJson(NEWS_URL));
  if (!feed.posts.length) throw new Error("no posts");
  return feed;
});
