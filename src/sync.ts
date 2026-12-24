import { useEffect, useRef, useState } from "react";
import { firebaseConfig } from "./firebaseConfig";
import { useLocal } from "./store";

export interface MapPin {
  x: number; // 0–1 across the map
  y: number; // 0–1 down the map
  label: string;
  at: number;
}

export interface LiveMember {
  uid: string;
  name: string;
  items: Record<string, number>;
  pins: Record<string, MapPin>;
  at: number;
}

export const syncAvailable = firebaseConfig != null;

/** Random crew code: 16 letters/digits without look-alikes. */
export function newCrewCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => abc[b % abc.length]).join("");
}
export const normalizeCrewCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

type Db = typeof import("firebase/database");
let ready: Promise<{ db: import("firebase/database").Database; uid: string; fb: Db }> | null = null;

function connect() {
  if (!firebaseConfig) throw new Error("Live sync isn't set up.");
  ready ??= (async () => {
    const [{ initializeApp }, auth, fb] = await Promise.all([import("firebase/app"), import("firebase/auth"), import("firebase/database")]);
    const app = initializeApp(firebaseConfig!);
    const a = auth.getAuth(app);
    const cred = await auth.signInAnonymously(a);
    return { db: fb.getDatabase(app), uid: cred.user.uid, fb };
  })();
  ready.catch(() => (ready = null));
  return ready;
}

/**
 * Keeps your items in the crew's live list and returns everyone else's.
 * Runs app-wide so your counts stay current whichever tab you're on.
 */
export function useCrewSync(name: string, counts: Record<string, number>, pins: Record<string, MapPin> = {}) {
  const [crewId, setCrewId] = useLocal<string>("fence.liveCrew", "");
  const [members, setMembers] = useState<LiveMember[]>([]);
  const [status, setStatus] = useState<"off" | "connecting" | "live" | "error">("off");
  const [error, setError] = useState("");
  const uidRef = useRef("");

  // Listen to the crew.
  useEffect(() => {
    if (!crewId || !syncAvailable) {
      setMembers([]);
      setStatus("off");
      return;
    }
    let unsub: (() => void) | undefined;
    let stop = false;
    setStatus("connecting");
    connect()
      .then(({ db, uid, fb }) => {
        if (stop) return;
        uidRef.current = uid;
        unsub = fb.onValue(
          fb.ref(db, `crews/${crewId}/members`),
          (snap) => {
            const val = (snap.val() ?? {}) as Record<string, Omit<LiveMember, "uid">>;
            setMembers(
              Object.entries(val)
                .filter(([k]) => k !== uid)
                .map(([k, v]) => {
                  const items = { ...(v.items ?? {}) };
                  delete items._;
                  return { uid: k, name: v.name || "Friend", items, pins: v.pins ?? {}, at: v.at ?? 0 };
                })
                .sort((x, y) => x.name.localeCompare(y.name)),
            );
            setStatus("live");
            setError("");
          },
          (e) => {
            setStatus("error");
            setError(e.message);
          },
        );
      })
      .catch((e) => {
        if (stop) return;
        setStatus("error");
        setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      stop = true;
      unsub?.();
    };
  }, [crewId]);

  // Publish your items, a moment after they stop changing.
  useEffect(() => {
    if (!crewId || !syncAvailable) return;
    const t = setTimeout(() => {
      connect()
        .then(({ db, uid, fb }) =>
          fb.set(fb.ref(db, `crews/${crewId}/members/${uid}`), {
            name: (name || "Friend").slice(0, 24),
            // Firebase drops empty objects, and the rules need "items", so an empty bag sends a placeholder.
            items: Object.keys(counts).length ? counts : { _: 0 },
            ...(Object.keys(pins).length ? { pins } : {}),
            at: Date.now(),
          }),
        )
        .catch((e) => {
          setStatus("error");
          setError(e instanceof Error ? e.message : String(e));
        });
    }, 1200);
    return () => clearTimeout(t);
  }, [crewId, name, counts, pins]);

  /** Takes your entry out of the crew's list but keeps the crew code in this browser. */
  const removeEntry = async (id = crewId) => {
    if (!id || !syncAvailable) return;
    try {
      const { db, uid, fb } = await connect();
      await fb.remove(fb.ref(db, `crews/${id}/members/${uid}`));
    } catch {
      /* already gone */
    }
  };
  const leave = () => {
    setCrewId("");
    return removeEntry(crewId);
  };

  return { crewId, join: (code: string) => setCrewId(normalizeCrewCode(code)), leave, removeEntry, members, status, error };
}
export type CrewSync = ReturnType<typeof useCrewSync>;
