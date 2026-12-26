import { useEffect, useState } from "react";
import { money, type GameData } from "./data";
import type { Inventory } from "./inventory";
import { exportProgress, importProgress } from "./backup";
import { Icon, type IconName } from "./Icons";
import { useArmed, useStats } from "./stats";
import { useLocal } from "./store";
import { accountsAvailable, type Account } from "./useAccount";
import { syncLabel } from "./AccountSheet";

const MAIN: { id: string; label: string; icon: IconName }[] = [
  { id: "home", label: "Home", icon: "home" },
  { id: "collections", label: "Sets", icon: "layers" },
  { id: "keys", label: "Keys", icon: "key" },
  { id: "scan", label: "Scan", icon: "scan" },
  { id: "map", label: "Map", icon: "pin" },
];
const MORE: { id: string; label: string; icon: IconName; note: string }[] = [
  { id: "servers", label: "Servers", icon: "servers", note: "wipe timers" },
  { id: "crew", label: "Crew", icon: "crew", note: "share and trade" },
  { id: "sentence", label: "Sentence", icon: "scales", note: "prison time" },
  { id: "updates", label: "Updates", icon: "megaphone", note: "patch notes" },
];

/** The bar along the bottom of the phone layout, and the More sheet it opens. */
export function PhoneNav({ tab, scanning, inv, account, openAccount, snow, setSnow, startTour }: { tab: string; scanning: boolean; inv: Inventory; account: Account; openAccount: () => void; snow: boolean; setSnow: (v: boolean) => void; startTour: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [tab]);
  const inMore = MORE.some((m) => m.id === tab);
  return (
    <>
      {open && <MoreSheet tab={tab} inv={inv} account={account} openAccount={openAccount} snow={snow} setSnow={setSnow} startTour={startTour} onClose={() => setOpen(false)} />}
      <nav className="phone-nav" aria-label="Main">
        {MAIN.map((t) => (
          <a key={t.id} href={`#${t.id}`} className={!open && tab === t.id ? "on" : ""} aria-current={tab === t.id ? "page" : undefined} onClick={() => setOpen(false)}>
            <span>
              <Icon name={t.icon} size={22} />
            </span>
            {t.label}
            {t.id === "scan" && scanning && <i className="live-dot" title="Live scan running" />}
          </a>
        ))}
        <button className={open || inMore ? "on" : ""} aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="dots" aria-hidden="true">
            •••
          </span>
          More
        </button>
      </nav>
    </>
  );
}

function MoreSheet({ tab, inv, account, openAccount, snow, setSnow, startTour, onClose }: { tab: string; inv: Inventory; account: Account; openAccount: () => void; snow: boolean; setSnow: (v: boolean) => void; startTour: () => void; onClose: () => void }) {
  const [name, setName] = useLocal("fence.name", "");
  const [msg, setMsg] = useState("");
  const [wipeArmed, pressWipe] = useArmed(inv.clear);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className="backdrop" onClick={onClose} />
      <section className="more-sheet" aria-label="More">
        <label className="more-name">
          <span className="avatar">
            <Icon name="mask" />
          </span>
          <input className="name" value={name} placeholder="YOUR NAME" maxLength={20} onChange={(e) => setName(e.target.value.toUpperCase())} aria-label="Your name" />
          <small>tap to edit</small>
        </label>
        {accountsAvailable && (
          <button
            className="more-row"
            onClick={() => {
              onClose();
              openAccount();
            }}
          >
            <Icon name="cloud" size={22} /> {account.user ? "Account" : "Sign in"} <small>{account.user ? syncLabel(account) : "sync with your PC"}</small>
          </button>
        )}
        {MORE.map((m) => (
          <a key={m.id} href={`#${m.id}`} className={tab === m.id ? "more-row on" : "more-row"} onClick={onClose}>
            <Icon name={m.icon} size={22} /> {m.label} <small>{m.note}</small>
          </a>
        ))}
        <button className="more-row" onClick={() => (name.trim() ? (setMsg(""), exportProgress()) : setMsg("Set your name first."))}>
          <Icon name="upload" size={22} /> Export progress <small>{msg ? <span className="error">{msg}</span> : "save a backup file"}</small>
        </button>
        <label className="more-row">
          <Icon name="copy" size={22} /> Import progress <small>replaces what's here</small>
          <input
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) importProgress(f).catch((err) => setMsg(err.message));
            }}
          />
        </label>
        <button
          className="more-row"
          onClick={() => {
            onClose();
            startTour();
          }}
        >
          <Icon name="flag" size={22} /> Take the tour <small>a quick look around</small>
        </button>
        <button className="more-row" onClick={() => setSnow(!snow)}>
          <span className="more-flake" aria-hidden="true">
            ❄
          </span>{" "}
          Snow <small>{snow ? "on" : "off"}</small>
        </button>
        <button className="more-row wipe-row" onClick={pressWipe}>
          <Icon name="refresh" size={22} /> {wipeArmed ? "Sure? Tap again" : "New wipe"} <small>{wipeArmed ? "clears everything" : "resets collections and keys"}</small>
        </button>
      </section>
    </>
  );
}

const short = (n: number) => (n >= 1e6 ? `$${+(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `$${Math.round(n / 1e3)}K` : money(n));

/** Ready and packed totals at the top of Collections. */
export function PhoneSummary({ data, inv }: { data: GameData; inv: Inventory }) {
  const s = useStats(data, inv);
  const [armed, press] = useArmed(inv.sell);
  return (
    <div className="phone-sum">
      <div className="sum-box">
        <div>
          <small>Ready to pack</small>
          <strong>
            {s.ready} · {short(s.readyValue)}
          </strong>
        </div>
      </div>
      <div className="sum-box">
        <div>
          <small>
            Packed
            {s.packed > 0 && (
              <button className="link-btn" onClick={() => inv.unpackLast((id) => data.catalog.collections[id].items)}>
                undo
              </button>
            )}
          </small>
          <strong>
            {s.packed} · {short(s.packedValue)}
          </strong>
        </div>
        <button className={armed ? "sell-btn armed" : "sell-btn"} disabled={!s.packed} onClick={press}>
          {armed ? "SURE?" : "SELL"}
        </button>
      </div>
    </div>
  );
}
