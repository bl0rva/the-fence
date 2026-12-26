// The move from bl0rva.github.io/the-fence to thefence.vip. Browsers keep saved progress per
// address, so the old site hands it over in the link's #fragment, which is never sent to a server.
import { readProgress, writeProgress } from "./backup";

const OLD_ORIGIN = "https://bl0rva.github.io";
const NEW_SITE = "https://thefence.vip/";
const HASH = "#move=";

export const onOldSite = location.origin === OLD_ORIGIN;

/** True once thefence.vip is up, so the old site never sends anyone to a dead address. */
export async function newSiteReady() {
  try {
    const res = await fetch(`${NEW_SITE}ready.json`, { cache: "no-store" });
    return res.ok && (await res.json()).ready === true;
  } catch {
    return false;
  }
}

async function pipe(bytes: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(through)).arrayBuffer());
}

export async function moveLink() {
  const packed = await pipe(new TextEncoder().encode(JSON.stringify(readProgress())), new CompressionStream("deflate-raw"));
  let bin = "";
  for (const b of packed) bin += String.fromCharCode(b);
  return NEW_SITE + HASH + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const hasProgress = () =>
  ["robrun.inventory.v1", "fence.packed", "fence.keyRuns", "fence.mapPins", "fence.liveCrew", "fence.name"].some(
    (k) => !["{}", "[]", '""', "null", null].includes(localStorage.getItem(k)),
  );

/** Runs before the app starts: takes in progress handed over by the old site. */
export async function receiveMove() {
  if (onOldSite || !location.hash.startsWith(HASH)) return;
  const code = location.hash.slice(HASH.length);
  history.replaceState(null, "", "#collections");
  try {
    const bin = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
    const json = await pipe(Uint8Array.from(bin, (c) => c.charCodeAt(0)), new DecompressionStream("deflate-raw"));
    const data = JSON.parse(new TextDecoder().decode(json));
    // Ask first if this would replace something, or if the link didn't come from the old site.
    const fromOldSite = document.referrer.startsWith(`${OLD_ORIGIN}/`);
    if ((hasProgress() || !fromOldSite) && !confirm("Load the progress from this link? It replaces what The Fence has saved in this browser.")) return;
    writeProgress(data);
  } catch {
    alert("Your progress didn't come across. On the old site, use Export, then Import the file here.");
  }
}
