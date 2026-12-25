import { useCallback, useEffect, useRef, useState } from "react";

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
  // Only values set here get saved. Saving one that came from another hook, or taking in our own
  // announcement, could undo something newer, like the next letter typed.
  const [state, setState] = useState(() => ({ value: read(), mine: true }));
  const announcing = useRef(false);
  const setValue = useCallback(
    (v: T | ((old: T) => T)) =>
      setState((old) => {
        const value = typeof v === "function" ? (v as (old: T) => T)(old.value) : v;
        return Object.is(value, old.value) ? old : { value, mine: true };
      }),
    [],
  );
  useEffect(() => {
    if (!state.mine) return;
    try {
      const next = JSON.stringify(state.value);
      if (localStorage.getItem(key) !== next) {
        localStorage.setItem(key, next);
        announcing.current = true;
        window.dispatchEvent(new CustomEvent("fence-local", { detail: key }));
      }
    } catch {
      /* storage unavailable */
    } finally {
      announcing.current = false;
    }
  }, [key, state]);
  useEffect(() => {
    const onChange = (e: Event) => {
      if ((e as CustomEvent).detail === key && !announcing.current) setState({ value: read(), mine: false });
    };
    window.addEventListener("fence-local", onChange);
    return () => window.removeEventListener("fence-local", onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return [state.value, setValue];
}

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
