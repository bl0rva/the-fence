// Runs recognition across several Web Workers.
import type { Candidate, Detection, RGBA, ZoneInfo } from "./detector";
import { isShipmentsOpen, type ShipmentHit, type ShipmentRead } from "./shipments";
import { BASE } from "../data";

export interface DetectResult {
  zones: ZoneInfo[];
  detections: Detection[];
  /** unlocked tiles in the Shipments window, or null when it isn't open */
  shipments: ShipmentHit[] | null;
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

  async detect(img: RGBA, reset = false): Promise<DetectResult> {
    await this.ready;
    const t0 = performance.now();
    // The tree's rows of tiles can pass for an inventory, so never look for one while it's open.
    if (isShipmentsOpen(img)) return { zones: [], detections: [], shipments: await this.readShipments(img), ms: performance.now() - t0 };
    const { zones } = await this.clients[0].ask<{ zones: ZoneInfo[] }>({ type: "zones", img, reset });
    if (!zones.length) {
      // it may still be the tree, in a picture whose colours are off
      const seen = await this.readShipments(img).catch(() => []);
      return { zones, detections: [], shipments: seen.length ? seen : null, ms: performance.now() - t0 };
    }
    const parts = await Promise.all(this.clients.map((c) => c.ask<{ candidates: Candidate[][] }>({ type: "candidates", img, zones })));
    const merged = zones.map((_, zi) => parts.flatMap((p) => p.candidates[zi]));
    const { detections } = await this.clients[0].ask<{ detections: Detection[] }>({ type: "select", img, zones, candidates: merged });
    return { zones, detections, shipments: null, ms: performance.now() - t0 };
  }

  private async readShipments(img: RGBA): Promise<ShipmentHit[]> {
    const base = new URL(BASE, location.href).href;
    const { read } = await this.clients[0].ask<{ read: ShipmentRead }>({ type: "shipments", base, img });
    return read.unlocked;
  }

  dispose() {
    for (const c of this.clients) c.w.terminate();
  }
}
