// Backup of everything The Fence keeps in this browser, as a small JSON file.
const PREFIXES = ["robrun.", "fence."];
const FORMAT = "the-fence-backup";

/** Everything saved in this browser, by localStorage key. */
export function readProgress() {
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (PREFIXES.some((p) => k.startsWith(p))) data[k] = localStorage.getItem(k)!;
  }
  return data;
}

/** Replaces this browser's progress. Throws with a readable message if there is nothing to load. */
export function writeProgress(data: Record<string, unknown>) {
  const entries = Object.entries(data).filter(([k, v]) => PREFIXES.some((p) => k.startsWith(p)) && typeof v === "string");
  if (!entries.length) throw new Error("That backup is empty.");
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i)!;
    if (PREFIXES.some((p) => k.startsWith(p))) localStorage.removeItem(k);
  }
  for (const [k, v] of entries) localStorage.setItem(k, v as string);
}

export function exportProgress() {
  const blob = new Blob([JSON.stringify({ format: FORMAT, version: 1, savedAt: new Date().toISOString(), data: readProgress() }, null, 1)], {
    type: "application/json",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `the-fence-progress-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Restores a backup file over this browser's progress. Throws with a readable message on a bad file. */
export async function importProgress(file: File) {
  let json: { format?: string; data?: Record<string, unknown> };
  try {
    json = JSON.parse(await file.text());
  } catch {
    throw new Error("That file isn't a Fence backup.");
  }
  if (json.format !== FORMAT || !json.data || typeof json.data !== "object") throw new Error("That file isn't a Fence backup.");
  writeProgress(json.data);
  location.reload();
}
