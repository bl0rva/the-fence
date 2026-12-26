import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { hasProgress, onOldSite } from "./move";
import { useLocal } from "./store";
import "./tour.css";

interface Stop {
  tab: string;
  /** What to light up on that tab. */
  target: (phone: boolean) => string;
  title: string;
  text: (phone: boolean, needsName: boolean) => string;
  /** The lit part can be used during the tour. */
  live?: boolean;
  /** The lit part is long: the card sits at the bottom and the page scrolls behind it. */
  dock?: boolean;
}

const canShare = !!navigator.mediaDevices?.getDisplayMedia;

const STOPS: Stop[] = [
  {
    tab: "collections",
    target: () => ".set-card",
    title: "Collections",
    text: (phone) => `Every set in the game is listed here. ${phone ? "Tap" : "Click"} an item to see where to find it, and mark the ones you have.`,
    live: true,
  },
  {
    tab: "scan",
    target: (phone) => (phone ? ".detect-bar .primary" : ".detect-bar .controls"),
    title: "Scan",
    text: (phone) =>
      phone || !canShare
        ? `Pick a screenshot of your bag or storage, and the collection items in it are added to your tracker. The image stays on your ${phone ? "phone" : "device"}.`
        : "Share your game window, and the collection items in your bag or storage are added to your tracker as you play. You can also upload a screenshot. Nothing leaves your PC.",
  },
  {
    tab: "keys",
    target: () => "main .filters",
    title: "Keys and Map",
    text: () => "Keep track of your keys here and see what you can run with them. The Map tab shows which building each key opens.",
  },
  {
    tab: "crew",
    target: () => ".live-crew .code-box",
    title: "Crew",
    text: (_, needsName) => `${needsName ? "Enter your name, then start" : "Start"} a crew or join one with a code. You'll see which items your friends have and what you can trade.`,
    live: true,
  },
  {
    tab: "servers",
    target: () => ".servers > .panel:last-child",
    title: "Servers",
    text: (phone) => `${phone ? "Tap" : "Click"} the star next to your server to pin it. Home will then show how long until it wipes.`,
    live: true,
    dock: true,
  },
];

const isNew = () => !onOldSite && !hasProgress() && (localStorage.getItem("fence.pinnedServer") ?? "null") === "null";

/**
 * The tour for first visits. The page you're on decides the stop, so the back button works too.
 * It offers itself once, on Home, to people with nothing saved.
 */
export function useTour(tab: string) {
  const [seen, setSeen] = useLocal("fence.tour", false);
  const [on, setOn] = useState(false);
  const known = tab === "home" || STOPS.some((s) => s.tab === tab);
  if (on && !known) setOn(false);
  const offer = !seen && tab === "home" && isNew();
  const start = useCallback(() => {
    setSeen(true);
    setOn(true);
    location.hash = STOPS[0].tab;
  }, [setSeen]);
  const end = useCallback(() => {
    setSeen(true);
    setOn(false);
  }, [setSeen]);
  return { showing: on || offer, start, end };
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
const GAP = 12;
const PAD = 8;

export default function Tour({ tab, phone, start, end, signIn }: { tab: string; phone: boolean; start: () => void; end: () => void; signIn?: () => void }) {
  const n = STOPS.findIndex((s) => s.tab === tab);
  const stop = STOPS[n] as Stop | undefined;
  const card = useRef<HTMLElement>(null);
  const [hole, setHole] = useState<Box | null>(null);
  const [cardAt, setCardAt] = useState<{ left: number; top: number } | null>(null);
  const [name, setName] = useLocal("fence.name", "");
  const [pinned] = useLocal<number | null>("fence.pinnedServer", null);
  const pinnedBefore = useRef(pinned);
  // decided when the stop opens, so the field doesn't vanish on the first letter
  const [askName, setAskName] = useState(false);
  const [lastTab, setLastTab] = useState("");
  if (tab !== lastTab) {
    setLastTab(tab);
    setAskName(tab === "crew" && !name.trim());
  }

  // Follow the lit part while the page loads, scrolls or resizes.
  useLayoutEffect(() => {
    let frame = 0;
    let scrolled = false;
    let was = "";
    const place = () => {
      frame = requestAnimationFrame(place);
      const c = card.current;
      if (!c || !c.offsetHeight) return;
      const W = document.documentElement.clientWidth, H = window.innerHeight;
      const top = phone ? (document.querySelector(".phone-top")?.getBoundingClientRect().bottom ?? 0) : 0;
      const bottom = phone ? (document.querySelector(".phone-nav")?.getBoundingClientRect().top ?? H) : H;
      const cw = c.offsetWidth, ch = c.offsetHeight;
      const el = stop && document.querySelector(stop.target(phone));
      let box: Box | null = null;
      let at = { left: (W - cw) / 2, top: Math.max(top + GAP, (top + bottom - ch) / 2) };
      if (el) {
        let r = el.getBoundingClientRect();
        if (!scrolled) {
          scrolled = true;
          if (stop.dock || r.bottom + PAD + GAP + ch > bottom - 4) window.scrollTo(0, Math.max(0, window.scrollY + r.top - top - PAD - GAP));
          r = el.getBoundingClientRect();
        }
        const l = Math.max(4, r.left - PAD), right = Math.min(W - 4, r.right + PAD);
        const t = Math.max(top + 4, r.top - PAD);
        let b = r.bottom + PAD;
        const left = Math.min(W - cw - 16, Math.max(16, r.left));
        if (stop.dock) {
          // beside the list where there's width for it, under it on an upright phone
          const under = W < 700;
          at = { left: under ? left : W - cw - 24, top: bottom - ch - GAP };
          b = Math.min(b, under ? at.top - GAP : bottom - 4);
        } else {
          const below = b + GAP, above = t - GAP - ch;
          at = { left, top: below + ch <= bottom - 4 ? below : above >= top + 4 ? above : bottom - ch - GAP };
        }
        if (b > t) box = { left: l, top: t, width: right - l, height: b - t };
      }
      const now = JSON.stringify([box, at]);
      if (now !== was) {
        was = now;
        setHole(box);
        setCardAt(at);
      }
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [stop, phone]);

  useEffect(() => card.current?.focus({ preventScroll: true }), [tab]);

  useEffect(() => {
    // an item's details and the sign-in window close on Escape too, and they're on top
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector(".drawer, .account-wrap") && end();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [end]);

  const finish = useCallback(() => {
    end();
    location.hash = "home";
  }, [end]);

  // Pinning a server is the last thing to do, so go and show its countdown.
  useEffect(() => {
    if (stop?.tab !== "servers" || pinned == null || pinned === pinnedBefore.current) return;
    const t = setTimeout(finish, 700);
    return () => clearTimeout(t);
  }, [stop, pinned, finish]);

  const last = n === STOPS.length - 1;
  const h = hole;
  return (
    <div className="tour">
      {h ? (
        <>
          <div className="tour-dim" style={{ left: 0, right: 0, top: 0, height: h.top }} />
          <div className="tour-dim" style={{ left: 0, right: 0, top: h.top + h.height, bottom: 0 }} />
          <div className="tour-dim" style={{ left: 0, width: h.left, top: h.top, height: h.height }} />
          <div className="tour-dim" style={{ left: h.left + h.width, right: 0, top: h.top, height: h.height }} />
          <div className={stop?.live ? "tour-ring live" : "tour-ring"} style={h} />
        </>
      ) : (
        <div className="tour-dim" style={{ inset: 0 }} />
      )}
      <section
        ref={card}
        className={stop ? "tour-card" : "tour-card welcome"}
        role="dialog"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        tabIndex={-1}
        style={cardAt ?? { visibility: "hidden" }}
      >
        <h2 id="tour-title">{stop ? stop.title : "New to The Fence?"}</h2>
        <p id="tour-text">
          {stop
            ? stop.text(phone, askName)
            : "The Fence tracks your ROB RUN collections and shows you where to find the items you're missing. The tour takes about a minute."}
        </p>
        {askName && (
          <input value={name} placeholder="YOUR NAME" maxLength={20} onChange={(e) => setName(e.target.value.toUpperCase())} aria-label="Your name" />
        )}
        {stop ? (
          <div className="tour-row">
            <small>
              {n + 1} of {STOPS.length}
            </small>
            {!last && (
              <button className="tour-skip" onClick={end}>
                Skip
              </button>
            )}
            {last ? (
              <button className="primary" onClick={finish}>
                Finish
              </button>
            ) : (
              <button className="primary" onClick={() => (location.hash = STOPS[n + 1].tab)}>
                Next
              </button>
            )}
          </div>
        ) : (
          <div className="tour-row">
            <button className="primary" onClick={start}>
              Start the tour
            </button>
            {signIn && (
              <button className="tour-skip" onClick={signIn}>
                I already have an account
              </button>
            )}
            <button className="tour-skip" onClick={end}>
              Skip
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
