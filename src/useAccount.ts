import { useCallback, useEffect, useRef, useState } from "react";
import type { AuthCredential, User, UserCredential } from "firebase/auth";
import { collect, describe, describeRemote, dropShadow, hasProgress, link, localValues, readShadow, remoteValues, sameProgress, takeIn, toSend, type Entries } from "./cloud";
import { loadAuth, loadStore, type AuthKit } from "./firebase";
import { firebaseConfig } from "./firebaseConfig";
import { onOldSite } from "./move";

export const accountsAvailable = firebaseConfig != null && !onOldSite;

const QUIET = 4000; // save this long after the last change…
const LONGEST = 20_000; // …but never later than this after the first
const RETRY = 60_000;

export type SyncStatus = "off" | "connecting" | "synced" | "saving" | "offline" | "error";
/** Asked when this browser and the account both have different progress. */
export interface Choice {
  device: string;
  account: string;
}

const codeOf = (e: unknown) => (e as { code?: string })?.code ?? "";

export function readable(e: unknown): string {
  switch (codeOf(e)) {
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "";
    case "auth/popup-blocked":
      return "Your browser blocked the Google window. Allow pop-ups, or open thefence.vip in Safari or Chrome.";
    case "auth/unauthorized-domain":
    case "auth/operation-not-allowed":
    case "auth/configuration-not-found":
      return "This kind of sign-in isn't switched on yet.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "That email and password don't match an account.";
    case "auth/email-already-in-use":
      return "That email already has an account. Sign in instead.";
    case "auth/invalid-email":
    case "auth/missing-email":
      return "Enter a valid email address.";
    case "auth/weak-password":
    case "auth/password-does-not-meet-requirements":
      return "Use a longer password (at least 8 characters).";
    case "auth/missing-password":
      return "Enter your password.";
    case "auth/too-many-requests":
      return "Too many tries. Wait a few minutes, then try again.";
    case "auth/network-request-failed":
      return "No connection. Try again when you're online.";
    case "permission-denied":
      return "The account's storage refused this. Its rules may not be set up yet.";
    case "resource-exhausted":
      return "Today's free sync limit is used up. Your progress is saved here and will sync tomorrow.";
    default:
      return e instanceof Error ? e.message.replace(/^Firebase: /, "") : String(e);
  }
}

/** What signing in and out has to do to the crew. */
interface CrewSteps {
  /** Take this browser's entry out, just before it changes user. */
  remove: () => Promise<void>;
  /** Put it back, if changing user failed. */
  republish: () => void;
  forget: () => void;
}

/** The signed-in account and its live sync. `changed` is everything on the page that should be saved. */
export function useAccount(changed: unknown[], crew: CrewSteps) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<SyncStatus>("off");
  const [error, setError] = useState("");
  const [choice, setChoice] = useState<Choice | null>(null);
  /** True once this browser follows the account, so nothing old is published to the crew before that. */
  const [linked, setLinked] = useState(false);
  const [wanted, setWanted] = useState(() => accountsAvailable && !!readShadow());
  const [attempt, setAttempt] = useState(0);
  /** Firebase Auth has loaded and said who is signed in. */
  const [ready, setReady] = useState(false);
  const kit = useRef<AuthKit | null>(null);
  const remote = useRef<Entries | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const firstChange = useRef(0);
  const uid = user?.uid ?? "";

  // Load Firebase Auth for people who signed in before, or once the sign-in window opens.
  useEffect(() => {
    if (!wanted) return;
    let off: (() => void) | undefined;
    let stop = false;
    loadAuth().then(
      (k) => {
        if (stop) return;
        kit.current = k;
        off = k.fa.onAuthStateChanged(k.auth, (u) => {
          setUser(u && !u.isAnonymous ? u : null);
          setReady(true);
        });
      },
      (e) => {
        if (stop) return;
        setError(readable(e));
        setReady(true);
      },
    );
    return () => {
      stop = true;
      off?.();
    };
  }, [wanted]);

  const save = useCallback(async () => {
    clearTimeout(timer.current);
    firstChange.current = 0;
    if (!uid || !remote.current) return;
    const send = toSend(uid, remote.current);
    if (!Object.keys(send).length) return setStatus((s) => (s === "saving" ? "synced" : s));
    try {
      const { fs, store } = await loadStore();
      await fs.setDoc(fs.doc(store, "users", uid), { e: send }, { merge: true });
    } catch (e) {
      setStatus("error");
      setError(readable(e));
    }
  }, [uid]);

  /** Notes changes now, and saves them once things go quiet. */
  const note = useCallback(() => {
    if (!uid || !remote.current) return;
    collect(uid);
    if (!Object.keys(toSend(uid, remote.current)).length) return;
    firstChange.current ||= Date.now();
    setStatus((s) => (s === "offline" ? s : "saving"));
    clearTimeout(timer.current);
    timer.current = setTimeout(save, Math.min(QUIET, Math.max(0, firstChange.current + LONGEST - Date.now())));
  }, [uid, save]);

  // Follow the account's copy.
  useEffect(() => {
    if (!uid) {
      setStatus("off");
      return;
    }
    let stop = false;
    let off: (() => void) | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const failed = (e: unknown) => {
      if (stop) return;
      setStatus("error");
      setError(readable(e));
      if (readShadow()?.uid === uid) setLinked(true); // the crew can still go on
      retry = setTimeout(() => setAttempt((a) => a + 1), RETRY);
    };
    setStatus("connecting");
    collect(uid); // changes made while signed in but not connected
    loadStore().then(({ fs, store }) => {
      if (stop) return;
      off = fs.onSnapshot(
        fs.doc(store, "users", uid),
        { includeMetadataChanges: true },
        (snap) => {
          if (stop || snap.metadata.hasPendingWrites) return;
          // Without a connection this is only a guess at what the account holds.
          if (snap.metadata.fromCache) return setStatus("offline");
          const entries = (snap.data()?.e ?? {}) as Entries;
          remote.current = entries;
          setError("");
          if (readShadow()?.uid !== uid) {
            const mine = localValues();
            const theirs = remoteValues(entries);
            if (hasProgress(mine) && hasProgress(theirs) && !sameProgress(mine, theirs)) {
              setChoice({ device: describe(mine), account: describeRemote(entries) });
              setStatus("synced");
              return;
            }
            link(uid, entries, hasProgress(theirs) ? "account" : "device");
          } else takeIn(uid, entries);
          setChoice(null);
          setLinked(true);
          setStatus("synced");
          note();
        },
        failed,
      );
    }, failed);
    return () => {
      stop = true;
      off?.();
      clearTimeout(retry);
      clearTimeout(timer.current);
      remote.current = null;
      setChoice(null);
      setLinked(false);
    };
  }, [uid, attempt, note]);

  // Anything that changed on this page. useLocal announces its own changes.
  useEffect(() => {
    note();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note, ...changed]);
  useEffect(() => {
    // don't leave changes waiting when the phone locks or the tab closes
    const onHide = () => document.visibilityState === "hidden" && save();
    window.addEventListener("fence-local", note);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("fence-local", note);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", save);
    };
  }, [note, save]);

  const choose = (keep: "account" | "device") => {
    if (!uid || !remote.current) return;
    link(uid, remote.current, keep);
    setChoice(null);
    setLinked(true);
    note();
  };

  const putBack = (e: unknown) => {
    crew.republish();
    throw e;
  };
  /**
   * Turns the anonymous crew user into the account, which keeps its place in the crew. If the
   * account already exists, leaves the crew entry behind and signs in to it instead.
   */
  const enter = async (upgrade: (k: AuthKit, u: User) => Promise<UserCredential>, fresh: (k: AuthKit) => Promise<UserCredential>, existing?: (k: AuthKit, e: unknown) => AuthCredential | null) => {
    const k = kit.current;
    if (!k) throw new Error("Still loading. Try again in a moment.");
    const u = k.auth.currentUser;
    if (!u?.isAnonymous) return void (await fresh(k));
    try {
      await upgrade(k, u);
      setUser(k.auth.currentUser); // same user, so Firebase doesn't announce it
    } catch (e) {
      const cred = ["auth/credential-already-in-use", "auth/email-already-in-use"].includes(codeOf(e)) ? existing?.(k, e) : null;
      if (!cred) throw e;
      await crew.remove();
      await k.fa.signInWithCredential(k.auth, cred).catch(putBack);
    }
  };

  const google = () =>
    enter(
      (k, u) => k.fa.linkWithPopup(u, new k.fa.GoogleAuthProvider()),
      (k) => k.fa.signInWithPopup(k.auth, new k.fa.GoogleAuthProvider()),
      (k, e) => k.fa.GoogleAuthProvider.credentialFromError(e as never),
    );
  const create = (email: string, password: string) =>
    enter(
      (k, u) => k.fa.linkWithCredential(u, k.fa.EmailAuthProvider.credential(email, password)),
      (k) => k.fa.createUserWithEmailAndPassword(k.auth, email, password),
    );
  const signIn = async (email: string, password: string) => {
    const k = kit.current;
    if (!k) throw new Error("Still loading. Try again in a moment.");
    if (k.auth.currentUser?.isAnonymous) await crew.remove();
    await k.fa.signInWithEmailAndPassword(k.auth, email, password).catch(putBack);
  };
  const reset = async (email: string) => {
    const k = kit.current ?? (await loadAuth());
    await k.fa.sendPasswordResetEmail(k.auth, email);
  };
  const signOut = async () => {
    const k = kit.current;
    if (!k) return;
    collect(uid);
    await Promise.race([save(), new Promise((r) => setTimeout(r, 3000))]);
    // This browser keeps its copy. It leaves the crew, or you'd be in there twice.
    dropShadow();
    remote.current = null;
    await k.fa.signOut(k.auth);
    crew.forget();
  };

  return {
    user,
    status,
    error,
    choice,
    choose,
    ready: ready && !!kit.current,
    /** This browser may be behind the account, so it shouldn't tell the crew what it has yet. */
    behind: wanted && (!ready || (!!user && !linked)),
    prepare: useCallback(() => setWanted(true), []),
    google,
    create,
    signIn,
    reset,
    signOut,
  };
}
export type Account = ReturnType<typeof useAccount>;
