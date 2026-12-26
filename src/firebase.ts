// The one Firebase connection the site shares: crews (Realtime Database) and accounts (Auth + Firestore).
// Loaded only when something needs it.
import type { Auth, User } from "firebase/auth";
import { firebaseConfig } from "./firebaseConfig";

const emulator = import.meta.env.VITE_FIREBASE_EMULATOR === "1"; // local testing only

export type AuthKit = { app: import("firebase/app").FirebaseApp; auth: Auth; fa: typeof import("firebase/auth") };
let authKit: Promise<AuthKit> | null = null;

export function loadAuth(): Promise<AuthKit> {
  if (!firebaseConfig) return Promise.reject(new Error("Live sync isn't set up."));
  authKit ??= (async () => {
    const [{ initializeApp }, fa] = await Promise.all([import("firebase/app"), import("firebase/auth")]);
    const app = initializeApp(firebaseConfig!);
    const auth = fa.getAuth(app);
    if (emulator) fa.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    await auth.authStateReady();
    return { app, auth, fa };
  })();
  authKit.catch(() => (authKit = null));
  return authKit;
}

/** Whoever is signed in, or a new anonymous user: crews work without an account. */
let anon: Promise<User> | null = null;
export async function anyUser(): Promise<User> {
  const { auth, fa } = await loadAuth();
  if (auth.currentUser) return auth.currentUser;
  anon ??= fa
    .signInAnonymously(auth)
    .then((c) => c.user)
    .finally(() => (anon = null));
  return anon;
}

export async function loadCrewDb() {
  const { app } = await loadAuth();
  const fb = await import("firebase/database");
  const db = fb.getDatabase(app);
  if (emulator && !crewEmulated) {
    crewEmulated = true;
    fb.connectDatabaseEmulator(db, "127.0.0.1", 9000);
  }
  return { db, fb };
}
let crewEmulated = false;

let store: Promise<{ fs: typeof import("firebase/firestore"); store: import("firebase/firestore").Firestore }> | null = null;
export function loadStore() {
  store ??= (async () => {
    const { app } = await loadAuth();
    const fs = await import("firebase/firestore");
    const db = fs.getFirestore(app);
    if (emulator) fs.connectFirestoreEmulator(db, "127.0.0.1", 8080);
    return { fs, store: db };
  })();
  store.catch(() => (store = null));
  return store;
}
