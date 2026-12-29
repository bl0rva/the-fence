# The Fence

An unofficial fan-made companion site for **ROB RUN** by Kefir. Free, no ads, made for a group of friends.

**Not affiliated with Kefir.** Item names and art belong to Kefir.

## Tabs

- **Home**: your pinned server's wipe countdown and the latest ROB RUN updates.
- **Scan**: upload, paste or share your game window. Collection items in your bag, storage or car trunk get framed in their tier's colour and can be marked as found. Detection runs entirely in your browser.
- **Collections**: every Basic, Purple and Gold set, with where to find each item. Mark finished sets as packed, keep a running count of packed cargo and its value, and clear it when you sell.
- **Crew**: swap share codes with friends to see who holds what and which trades finish a set.
- **Sentence**: works out your prison sentence from what you've unlocked and own.
- **Servers**: live NA Veterans server list with wipe countdowns, new-server alerts and a pin for your server.
- **Updates**: ROB RUN patch notes and news from Steam, readable in full on the site, with a link to each post on Steam.

The first time someone opens Home with nothing saved, a short tour offers to show them around. "Take the tour" (page footer, or More on a phone) starts it again.

Progress is saved in your own browser (localStorage), and screenshots never leave it. If you sign in, your progress is also saved to your account (Firebase, readable only by you) so it stays the same on every device you sign in on. If you join a crew, your name, item counts and map pins are shared with that crew through Firebase. thefence.vip counts visits with Cloudflare Web Analytics, which uses no cookies.

## Running it locally

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
```

`scripts/fetch-servers.mjs` and `scripts/fetch-updates.mjs` refresh `public/data/servers.json` and `public/data/updates.json`.

## Accounts and sync

Signing in is optional. It uses Firebase Authentication (Google, or email and password) and keeps one Firestore document per account.

- `src/cloud.ts` splits progress into small entries with the time each one changed. The newest change to an entry wins, on any device.
- `src/useAccount.ts` signs in, follows the account live, and groups changes so a burst of taps is one save.
- `firestore.rules` holds the security rules. They aren't deployed automatically: paste them in the Firebase console under **Firestore Database → Rules** when they change.
- To test against the local Firebase emulators, build with `VITE_FIREBASE_EMULATOR=1`.

## Deploying

The site lives at <https://thefence.vip> on Cloudflare Pages, which builds every push to `main`:

- Build command `npm run build`, output directory `dist`. Node comes from `.node-version`.
- `functions/api` holds two small live endpoints, `/api/servers` and `/api/updates`, so the site needs no scheduled rebuilds. The server list comes from MetaForge (their API is free to use with a link in the footer), or from robrunserverlist.com when MetaForge fails (`shared/servers.mjs`). If both are down, the site shows the newest backup it can find: the last list that browser loaded, or the copy on the old GitHub address (below), which refreshes every few hours.
- `worker/servers-worker.js` is a separate worker, pasted in the Cloudflare dashboard. It serves the server list to the old address and posts the optional Discord alerts.

### Old address

Until everyone has moved, `.github/workflows/deploy.yml` also builds the site and deploys it to GitHub Pages on every push to `main` and every 10 minutes, refreshing the server list and Steam news each time. In the repo settings, set **Pages → Source** to **GitHub Actions**.

## License

GPL-3.0. See [LICENSE](LICENSE).
