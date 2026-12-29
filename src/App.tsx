import { useEffect, useRef, useState, type ReactNode } from "react";
import "./app.css";
import "./phone.css";
import "./home.css";
import { loadGameData, money, type GameData } from "./data";
import { useInventory, type Inventory } from "./inventory";
import { useLocal } from "./store";
import { useArmed, useStats } from "./stats";
import { PhoneNav } from "./Phone";
import { usePhone } from "./usePhone";
import DetectPage from "./Detect";
import CollectionsPage from "./pages/Collections";
import CrewPage from "./pages/Crew";
import HomePage from "./pages/Home";
import KeysPage from "./pages/Keys";
import MapPage from "./pages/Map";
import type { MapPin } from "./sync";
import SentencePage from "./pages/Sentence";
import MoveBanner from "./MoveBanner";
import Snow from "./Snow";
import Tour, { useTour } from "./Tour";
import { exportProgress, importProgress } from "./backup";
import { useCrewSync, type CrewSync } from "./sync";
import { accountsAvailable, useAccount } from "./useAccount";
import { AccountButton, AccountSheet } from "./AccountSheet";
import ServersPage from "./pages/Servers";
import UpdatesPage from "./pages/Updates";
import { Icon, type IconName } from "./Icons";

const TABS: { id: string; label: string; icon: IconName }[] = [
  { id: "home", label: "Home", icon: "home" },
  { id: "scan", label: "Scan", icon: "scan" },
  { id: "collections", label: "Collections", icon: "layers" },
  { id: "keys", label: "Keys", icon: "key" },
  { id: "map", label: "Map", icon: "pin" },
  { id: "crew", label: "Crew", icon: "crew" },
  { id: "sentence", label: "Sentence", icon: "scales" },
  { id: "servers", label: "Servers", icon: "servers" },
  { id: "updates", label: "Updates", icon: "megaphone" },
];

const tabFromHash = () => {
  const h = location.hash.slice(1).split("/")[0]; // "updates/123" is a post on the Updates tab
  if (h === "detect") return "scan";
  return TABS.some((t) => t.id === h) ? h : "home";
};

export default function App() {
  const [data, setData] = useState<GameData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const phone = usePhone();
  const [tab, setTab] = useState(tabFromHash);
  const [snow, setSnow] = useLocal("fence.snow", true);
  const [scanning, setScanning] = useState(false);
  const inv = useInventory();
  const [myName] = useLocal("fence.name", "");
  const [myPins, setMyPins] = useLocal<Record<string, MapPin>>("fence.mapPins", {});
  const crewRef = useRef<CrewSync>(null);
  const account = useAccount([inv.counts, inv.packed, inv.runs], {
    remove: async () => crewRef.current?.removeEntry(),
    republish: () => crewRef.current?.republish(),
    forget: () => crewRef.current?.forget(),
  });
  const sync = useCrewSync(myName, inv.counts, myPins, account.user?.uid, account.behind);
  useEffect(() => {
    crewRef.current = sync;
  });
  const [signingIn, setSigningIn] = useState(false);
  const openAccount = () => {
    account.prepare();
    setSigningIn(true);
  };

  useEffect(() => {
    loadGameData().then(setData, (e) => setError(String(e)));
  }, []);
  useEffect(() => {
    const onHash = () => {
      setTab(tabFromHash());
      if (phone) window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [phone]);

  const tour = useTour(tab);

  // The item recognizer is a big load, so a phone only starts it once the Scan tab is opened.
  const [scanOpened, setScanOpened] = useState(false);
  if (!scanOpened && (!phone || tab === "scan")) setScanOpened(true);

  return (
    <div className={`app${snow ? " winter" : ""}${phone ? ` phone on-${tab}` : ""}`}>
      {snow && <Snow />}
      {phone && (
        <header className="phone-top">
          <a className="brand" href="#home">
            <span className="game">ROB RUN</span>
            <span className="bar-v" />
            <span className="site">THE FENCE</span>
          </a>
        </header>
      )}
      {!phone && <header className="top panel">
        <a className="brand" href="#home">
          <span className="game">ROB RUN</span>
          <span className="bar-v" />
          <span className="site">THE FENCE</span>
        </a>
        <nav className="tabs">
          {TABS.map((t) => (
            <a key={t.id} href={`#${t.id}`} className={tab === t.id ? "tab on" : "tab"}>
              <Icon name={t.icon} />
              {t.label}
              {t.id === "scan" && scanning && <span className="live-dot" title="Live scan running" />}
            </a>
          ))}
        </nav>
      </header>}
      <MoveBanner leaveOldCrewEntry={() => sync.removeEntry()} />
      {data && !phone && <StatsBar data={data} inv={inv} accountButton={<AccountButton account={account} onOpen={openAccount} />} />}
      <main>
        {error && <p className="error">{error}</p>}
        {!data && !error && tab !== "home" && <p className="muted pad">Loading…</p>}
        {/* the scanner stays mounted on every tab, so a live screen share keeps scanning */}
        {data && scanOpened && (
          <div hidden={tab !== "scan"}>
            <DetectPage data={data} inv={inv} onLive={setScanning} />
          </div>
        )}
        {tab === "home" && <HomePage />}
        {data && tab === "collections" && <CollectionsPage data={data} inv={inv} />}
        {data && tab === "keys" && <KeysPage data={data} inv={inv} sync={sync} />}
        {data && tab === "map" && <MapPage data={data} inv={inv} sync={sync} myPins={myPins} setMyPins={setMyPins} myName={myName} />}
        {data && tab === "crew" && <CrewPage data={data} inv={inv} sync={sync} />}
        {tab === "sentence" && <SentencePage />}
        {tab === "servers" && <ServersPage />}
        {tab === "updates" && <UpdatesPage />}
      </main>
      <footer>
        Unofficial fan site, not affiliated with Kefir. Open source under GPL-3.0. Shipment data and server list from{" "}
        <a href="https://metaforge.app/rob-run" target="_blank" rel="noreferrer">
          MetaForge
        </a>
        . Item names and art belong to Kefir.{" "}
        <button className="link-btn" onClick={() => setSnow(!snow)}>
          {snow ? "Turn snow off" : "Let it snow"}
        </button>
        {" · "}
        <button className="link-btn" onClick={tour.start}>
          Take the tour
        </button>
      </footer>
      {(signingIn || account.choice) && <AccountSheet account={account} onClose={() => setSigningIn(false)} />}
      {phone && <PhoneNav tab={tab} scanning={scanning} inv={inv} account={account} openAccount={openAccount} snow={snow} setSnow={setSnow} startTour={tour.start} />}
      {tour.showing && <Tour tab={tab} phone={phone} start={tour.start} end={tour.end} signIn={accountsAvailable && !account.user ? openAccount : undefined} />}
    </div>
  );
}

function StatsBar({ data, inv, accountButton }: { data: GameData; inv: Inventory; accountButton: ReactNode }) {
  const [name, setName] = useLocal("fence.name", "");
  const [backupMsg, setBackupMsg] = useState("");
  const [armed, pressWipe] = useArmed(inv.clear);
  const [sellArmed, pressSell] = useArmed(inv.sell);
  const s = useStats(data, inv);
  return (
    <section className="stats-bar panel">
      <div className="who">
        <span className="avatar">
          <Icon name="mask" />
        </span>
        <div>
          <input
            className="name"
            value={name}
            placeholder="YOUR NAME"
            maxLength={20}
            onChange={(e) => setName(e.target.value.toUpperCase())}
            aria-label="Your name"
          />
          <small className="backup">
            <button
              className="link-btn"
              onClick={() => (name.trim() ? (setBackupMsg(""), exportProgress()) : setBackupMsg("Set your name first."))}
              title={name.trim() ? "Download your progress as a file" : "Set your name first"}
            >
              Export
            </button>
            ·
            <label className="link-btn" title="Load progress from a backup file (replaces what's here)">
              Import
              <input
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) importProgress(f).catch((err) => setBackupMsg(err.message));
                }}
              />
            </label>
            {backupMsg && <span className="error"> {backupMsg}</span>}
          </small>
          {accountButton}
        </div>
      </div>
      <div className="cash">
        <Icon name="layers" />
        <div>
          <small>Collections ready to pack</small>
          <strong>
            {s.ready} <em>· {money(s.readyValue)}</em>
          </strong>
        </div>
      </div>
      <div className="cash packed-stat">
        <Icon name="box" />
        <div>
          <small>
            Packed, not sold
            {s.packed > 0 && (
              <button className="link-btn" onClick={() => inv.unpackLast((id) => data.catalog.collections[id].items)} title="Undo the last pack">
                undo
              </button>
            )}
          </small>
          <strong>
            {s.packed} <em>· {money(s.packedValue)}</em>
          </strong>
        </div>
        <button
          className={sellArmed ? "sell-btn armed" : "sell-btn"}
          disabled={!s.packed}
          onClick={pressSell}
          title="You sold your packed cargo: clears the packed counter"
        >
          <Icon name="cash" size={16} /> {sellArmed ? "SURE?" : "SELL"}
        </button>
      </div>
      {(["basic", "purple", "gold"] as const).map((t) => (
        <div className="tier-count" key={t}>
          <span className={`sq ${t}`} />
          <div>
            <small>{t}</small>
            <strong>
              {s[t].done} / {s[t].all}
            </strong>
          </div>
        </div>
      ))}
      <button
        className={armed ? "wipe armed" : "wipe"}
        onClick={pressWipe}
      >
        <strong>
          <Icon name="refresh" /> {armed ? "SURE?" : "NEW WIPE"}
        </strong>
        <small>{armed ? "Click again to clear everything" : "Reset collections and keys"}</small>
      </button>
    </section>
  );
}
