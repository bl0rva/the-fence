import { useEffect, useState, type FormEvent } from "react";
import { accountsAvailable, readable, type Account } from "./useAccount";
import { describe, readSpare, swapSpare } from "./cloud";
import { Icon } from "./Icons";

export function syncLabel(a: Account) {
  switch (a.status) {
    case "synced":
      return "synced";
    case "saving":
      return "saving…";
    case "connecting":
      return "connecting…";
    case "offline":
      return "offline";
    case "error":
      return "not syncing";
    default:
      return "";
  }
}

/** Under your name in the desktop's top bar. */
export function AccountButton({ account, onOpen }: { account: Account; onOpen: () => void }) {
  if (!accountsAvailable) return null;
  return (
    <button className={`account-btn ${account.user ? account.status : ""}`} onClick={onOpen} title={account.user ? `Signed in as ${account.user.email}` : "Keep your progress the same on your phone and PC"}>
      <Icon name="cloud" size={14} /> {account.user ? syncLabel(account) : "Sign in to sync"}
    </button>
  );
}

export function AccountSheet({ account, onClose }: { account: Account; onClose: () => void }) {
  const locked = !!account.choice; // has to be answered (or signed out of) first
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !locked && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, locked]);
  return (
    <div className="account-wrap" onClick={(e) => e.target === e.currentTarget && !locked && onClose()}>
      <section className="account-sheet" role="dialog" aria-modal="true" aria-label="Account">
        {!locked && (
          <button className="x" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        )}
        {account.choice ? <Choose account={account} /> : account.user ? <SignedIn account={account} /> : <SignIn account={account} />}
      </section>
    </div>
  );
}

function SignIn({ account }: { account: Account }) {
  const [mode, setMode] = useState<"in" | "new">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [note, setNote] = useState("");
  const run = async (job: () => Promise<unknown>, done = "") => {
    setBusy(true);
    setMsg("");
    setNote("");
    try {
      await job();
      setNote(done);
    } catch (e) {
      setMsg(readable(e));
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (mode === "new" && password.length < 8) return setMsg("Use a longer password (at least 8 characters).");
    run(() => (mode === "new" ? account.create(email.trim(), password) : account.signIn(email.trim(), password)));
  };
  const off = busy || !account.ready;
  return (
    <>
      <h2>{mode === "new" ? "Create an account" : "Sign in"}</h2>
      <p className="muted">Keeps your sets, keys, pins and crew the same on your phone and PC. You can still use The Fence without it.</p>
      <button className="google-btn" disabled={off} onClick={() => run(account.google)}>
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
        Continue with Google
      </button>
      <div className="or">or</div>
      <form onSubmit={submit}>
        <input type="email" required placeholder="Email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" />
        <input
          type="password"
          required
          placeholder={mode === "new" ? "Password (8 or more characters)" : "Password"}
          autoComplete={mode === "new" ? "new-password" : "current-password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-label="Password"
        />
        <button className="primary" disabled={off}>
          {!account.ready && !account.error ? "Loading…" : mode === "new" ? "Create account" : "Sign in"}
        </button>
      </form>
      {(msg || (!account.ready && account.error)) && (
        <p className="error" role="alert">
          {msg || account.error}
        </p>
      )}
      {note && <p role="status">{note}</p>}
      <div className="account-links">
        <button
          className="link-btn"
          onClick={() => {
            setMode(mode === "new" ? "in" : "new");
            setMsg("");
            setNote("");
          }}
        >
          {mode === "new" ? "I already have an account" : "Create an account"}
        </button>
        {mode === "in" && (
          <button
            className="link-btn"
            disabled={off}
            onClick={() => (email.trim() ? run(() => account.reset(email.trim()), "If that email has an account, a reset link is on its way. Check spam too.") : setMsg("Enter your email first."))}
          >
            Forgot password
          </button>
        )}
      </div>
    </>
  );
}

function Choose({ account }: { account: Account }) {
  const c = account.choice!;
  return (
    <>
      <h2>Which progress do you want?</h2>
      <p className="muted">This device and your account have different progress. The one you don't pick is kept on this device, so you can switch back.</p>
      <button className="choice" onClick={() => account.choose("account")}>
        <strong>Use my account's</strong>
        <small>{c.account}</small>
      </button>
      <button className="choice" onClick={() => account.choose("device")}>
        <strong>Use this device's</strong>
        <small>{c.device}. Replaces what's in your account.</small>
      </button>
      <div className="account-links">
        <button className="link-btn" onClick={account.signOut}>
          Cancel and sign out
        </button>
      </div>
    </>
  );
}

function SignedIn({ account }: { account: Account }) {
  const [spare, setSpare] = useState(readSpare);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <h2>Account</h2>
      <p>
        {account.user!.email}
        <br />
        <span className="muted">
          {account.status === "synced" && "Everything is synced."}
          {account.status === "saving" && "Saving your latest changes…"}
          {account.status === "connecting" && "Connecting…"}
          {account.status === "offline" && "You're offline. Changes are kept here and sync once you're back."}
          {account.status === "error" && "Not syncing right now. Your progress is safe on this device."}
        </span>
      </p>
      {account.status === "error" && account.error && <p className="error">{account.error}</p>}
      <p className="muted">Sign in with the same account on your other device to see this progress there.</p>
      {spare && (
        <button
          className="choice"
          onClick={() => {
            swapSpare();
            setSpare(readSpare());
          }}
        >
          <strong>Switch to the other copy</strong>
          <small>
            {describe(spare.values)}, set aside {new Date(spare.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}. Your current copy takes its place.
          </small>
        </button>
      )}
      <button
        className="primary ghost"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await account.signOut().finally(() => setBusy(false));
        }}
      >
        Sign out
      </button>
      <p className="hint">Signing out leaves your progress on this device, but takes it out of your crew until you sign in again.</p>
    </>
  );
}
