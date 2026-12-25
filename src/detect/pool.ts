// Runs recognition across several Web Workers.
import type { Candidate, Detection, RGBA, ZoneInfo } from "./detector";
import type { CellScores, TableZone } from "./table";
import { BASE } from "../data";

export interface TableHit {
  zone: TableZone;
  cells: CellScores;
}

export interface DetectResult {
  zones: ZoneInfo[];
  detections: Detection[];
  ms: number;
}

class Client {
  w: Worker;
  n = 0;
  waiting = new Map<number, (v: any) => void>();
  fail = new Map<number, (e: Error) => void>();
  constructor() {
    this.w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.w.onmessage = (e) => {
      const { id, error } = e.data;
      if (error) this.fail.get(id)?.(new Error(error));
      else this.waiting.get(id)?.(e.data);
      this.waiting.delete(id);
      this.fail.delete(id);
    };
  }
  ask<T = any>(msg: object): Promise<T> {
    const id = ++this.n;
    return new Promise((res, rej) => {
      this.waiting.set(id, res);
      this.fail.set(id, rej);
      this.w.postMessage({ ...msg, id });
    });
  }
}

export class DetectorPool {
  clients: Client[] = [];
  ready: Promise<void>;

  constructor(items: string[], distractors: string[], threads = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1))) {
    this.clients = Array.from({ length: threads }, () => new Client());
    const base = new URL(BASE, location.href).href;
    this.ready = Promise.all(
      this.clients.map((c, i) =>
        c.ask({
          type: "init",
          base,
          items: items.filter((_, k) => k % threads === i),
          distractors: i === 0 ? distractors : [],
          digits: i === 0,
        }),
      ),
    ).then(() => undefined);
  }

  /** onTable gets the collection table (or null when its screen isn't open) before the slower item search. */
  async detect(img: RGBA, reset = false, onTable?: (table: TableHit | null) => void): Promise<DetectResult> {
    await this.ready;
    const t0 = performance.now();
    const { zones, table: tableZone } = await this.clients[0].ask<{ zones: ZoneInfo[]; table: TableZone | null }>({ type: "zones", img, reset });
    if (!tableZone) onTable?.(null);
    if (!zones.length) return { zones, detections: [], ms: performance.now() - t0 };
    if (tableZone) {
      const shares = await Promise.all(this.clients.map((c) => c.ask<{ cells: CellScores }>({ type: "table", img, table: tableZone })));
      onTable?.({ zone: tableZone, cells: tableZone.ticks.map((_, i) => Object.assign({}, ...shares.map((s) => s.cells[i]))) });
    }
    const parts = await Promise.all(this.clients.map((c) => c.ask<{ candidates: Candidate[][] }>({ type: "candidates", img, zones })));
    const merged = zones.map((_, zi) => parts.flatMap((p) => p.candidates[zi]));
    const { detections } = await this.clients[0].ask<{ detections: Detection[] }>({ type: "select", img, zones, candidates: merged });
    return { zones, detections, ms: performance.now() - t0 };
  }

  dispose() {
    for (const c of this.clients) c.w.terminate();
  }
}
