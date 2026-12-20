// Data: collection recipes and item origins compiled by the RobRun Helper project
// (https://github.com/LCozzoli/RobRunCollectionsHelper, GPL-3.0), from community
// data at robrunstash.vercel.app. Item names and icons come from the game files.

export type Tier = "basic" | "purple" | "gold";

export interface RecipeItem {
  id: string;
  quantity: number;
}

export interface Collection {
  id: number;
  tier: Tier;
  slot: "basic" | "additional" | "purple" | "gold";
  items: RecipeItem[];
}

export interface Item {
  id: string;
  name: string;
  tier: Tier;
  collections: number[];
}

export interface Catalog {
  date: string;
  collections: Collection[];
  items: Item[];
}

export interface Origin {
  guaranteed: boolean;
  label: string;
  places: string;
}

export interface KeyItem {
  id: string;
  name: string;
  rarity: "Uncommon" | "Epic" | "Legendary" | "Exotic";
  place: string;
  desc: string;
  value: number;
}

export interface KeyTool { id: string; name: string; note?: string; count?: number }
export interface KeyDetail {
  id: string;
  opens: "door" | "safe" | "sell";
  room: string | null;
  building: { name: string; x: number; y: number; mapUrl: string; heistUrl?: string; cameras?: number; alarmPanels?: number } | null;
  safesBehindDoor?: number | null;
  needs: KeyTool[];
  alsoUsefulHere: KeyTool[];
  howToGet: string | null;
  note?: string;
  confidence?: string;
}

export interface GameData {
  catalog: Catalog;
  keys: KeyItem[];
  keysById: Map<string, KeyItem>;
  keyDetails: Map<string, KeyDetail>;
  itemsById: Map<string, Item>;
  origins: Record<string, Origin[]>;
}

export const BASE = import.meta.env.BASE_URL;
export const dataUrl = (file: string) => `${BASE}data/${file}`;
export const iconUrl = (id: string) => dataUrl(`icons/${id}.png`);

export const TIERS: { tier: Tier; title: string; reward: number; groups: string }[] = [
  { tier: "basic", title: "Basic", reward: 50_000, groups: "Base 01–07 · Additional 01–07" },
  { tier: "purple", title: "Purple", reward: 150_000, groups: "Special 01–10" },
  { tier: "gold", title: "Gold", reward: 500_000, groups: "Unique 01–10" },
];

// Nicknames for each set (our own, from what the set holds); the game numbers them.
export const SET_NICKNAMES = [
  "Liquor Cabinet", "Garage", "Field Kit", "Gunsmith", "Jewelry Box", "Pharmacy", "Electronics",
  "Top Shelf", "Car Interior", "Camping", "Navigator", "Bling", "Back Alley Clinic", "Gamer",
  "Collector's Den", "High Society", "Tactical", "Road Trip", "Mystic", "Streamer", "Date Night",
  "Lucky Charms", "Survivor", "Pro Armorer",
  "Nightfall", "Big Boss", "The Cook", "Recon", "Penthouse", "Drone Op", "Royalty", "Glamour",
  "Precision", "Hall of Fame",
];
export const setNickname = (id: number) => SET_NICKNAMES[id] ?? collectionName(id);

export function collectionName(id: number): string {
  const group = id < 7 ? "Base" : id < 14 ? "Additional" : id < 24 ? "Special" : "Unique";
  const n = id < 14 ? (id % 7) + 1 : id < 24 ? id - 13 : id - 23;
  return `${group} ${String(n).padStart(2, "0")}`;
}

export const money = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

export const normalize = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// The origin data is written in French; this turns it into English using the
// translation table that ships with it.
type I18n = Record<string, Record<string, string>>;

function makeTranslator(i18n: I18n) {
  const one = (s: string) => {
    const e = i18n[s.replace(/'/g, "\u2019")] ?? i18n[s];
    return e?.en ?? s;
  };
  return (s: string) => s.split(", ").map(one).join(", ");
}

const MAX_PLACES = 6;

function parseOrigins(raw: Record<string, string[]>, i18n: I18n): Record<string, Origin[]> {
  const tr = makeTranslator(i18n);
  const out: Record<string, Origin[]> = {};
  for (const [id, lines] of Object.entries(raw)) {
    out[id] = lines.map((line) => {
      const [kind, head = "", placeList = ""] = line.split("|");
      const all = placeList.split(";").filter(Boolean);
      const fmt = (p: string) => {
        const [name, weight] = p.split("~");
        return weight ? `${tr(name)} (${weight})` : tr(name);
      };
      let label: string;
      let shown = all;
      if (head.startsWith("Acheter : ")) {
        const rest = head.slice(10);
        const cut = rest.lastIndexOf(", ");
        const seller = cut > 0 ? rest.slice(0, cut) : rest;
        const price = Number((cut > 0 ? rest.slice(cut + 2) : "").replace(/[^\d]/g, ""));
        label = price ? `Buy ${money(price)} from ${tr(seller)}` : `Buy from ${tr(seller)}`;
      } else if (head.startsWith("Fouiller : ")) {
        label = `Search "${tr(head.slice(11))}"`;
      } else if (head === "Objets qui traînent") {
        label = "Loose items (random spots)";
        shown = all.slice(0, MAX_PLACES);
      } else if (head === "Conteneurs (braquages)") {
        label = "Containers searched during heists";
        shown = all.slice(0, MAX_PLACES);
      } else if (head === "Butin aléatoire") {
        label = "Random loot";
      } else if (head === "Passe de combat (aléatoire)") {
        label = "Battle pass (random)";
      } else {
        label = tr(head);
      }
      let places = shown.map(fmt).join(", ");
      if (all.length > shown.length) places += ` + ${all.length - shown.length} more places`;
      return { guaranteed: kind === "G", label, places };
    });
  }
  return out;
}

export async function loadGameData(): Promise<GameData> {
  const get = (f: string) =>
    fetch(dataUrl(f)).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${f}`);
      return r.json();
    });
  const [catalog, origins, i18n, keyData, keyDetails] = await Promise.all([
    get("catalog.json"),
    get("origins.json"),
    get("origins-i18n.json"),
    get("keys.json"),
    get("key-details.json").catch(() => ({ keys: [] })),
  ]);
  const keys = (keyData.keys as KeyItem[]).sort((a, b) => b.value - a.value || a.place.localeCompare(b.place));
  return {
    catalog,
    keys,
    keysById: new Map(keys.map((k) => [k.id, k])),
    keyDetails: new Map((keyDetails.keys as KeyDetail[]).map((d) => [d.id, d])),
    itemsById: new Map((catalog as Catalog).items.map((i) => [i.id, i])),
    origins: parseOrigins(origins.items, i18n),
  };
}

export interface Progress {
  have: string[];
  part: string[];
  ratio: number;
  complete: boolean;
}

export function progressOf(c: Collection, count: (id: string) => number): Progress {
  const need = c.items.reduce((a, i) => a + i.quantity, 0);
  const got = c.items.reduce((a, i) => a + Math.min(count(i.id), i.quantity), 0);
  const have = c.items.filter((i) => count(i.id) >= i.quantity).map((i) => i.id);
  const part = c.items.filter((i) => count(i.id) > 0 && count(i.id) < i.quantity).map((i) => i.id);
  return { have, part, ratio: got / need, complete: have.length === c.items.length };
}
