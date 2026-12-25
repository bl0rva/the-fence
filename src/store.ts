import { useEffect, useState } from "react";

/** State kept in this browser's localStorage under one key. Hooks sharing a key stay in step. */
export function useLocal<T>(key: string, initial: T): [T, (v: T | ((old: T) => T)) => void] {
  const read = (): T => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  };
  const [value, setValue] = useState<T>(read);
  useEffect(() => {
    try {
      const next = JSON.stringify(value);
      if (localStorage.getItem(key) !== next) {
        localStorage.setItem(key, next);
        window.dispatchEvent(new CustomEvent("fence-local", { detail: key }));
      }
    } catch {
      /* storage unavailable */
    }
  }, [key, value]);
  useEffect(() => {
    const onChange = (e: Event) => {
      if ((e as CustomEvent).detail === key) setValue(read());
    };
    window.addEventListener("fence-local", onChange);
    return () => window.removeEventListener("fence-local", onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return [value, setValue];
}

/** The ids of your unlocked shipments: the Sentence tab shows them, the scan adds to them. */
export const UNLOCKED_KEY = "fence.sent.unlocked";

export function countdown(ms: number): string {
  if (ms <= 0) return "now";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
}

export function useNow(every = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}
