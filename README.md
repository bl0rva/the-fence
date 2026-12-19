# The Fence

An unofficial fan-made companion site for **ROB RUN** by Kefir. Free, no ads, made for a group of friends.

**Not affiliated with Kefir.** Item names and art belong to Kefir.

## Tabs

- **Scan**: upload, paste or share your game window. Collection items in your bag, storage or car trunk get framed in their tier's colour and can be marked as found. Detection runs entirely in your browser.
- **Collections**: every Basic, Purple and Gold set, with where to find each item. Mark finished sets as packed, keep a running count of packed cargo and its value, and clear it when you sell.
- **Crew**: swap share codes with friends to see who holds what and which trades finish a set.
- **Sentence**: works out your prison sentence from what you've unlocked and own.
- **Servers**: live NA Veterans server list with wipe countdowns, new-server alerts and a pin for your server.
- **Updates**: ROB RUN patch notes and news from Steam.

Progress is saved in your own browser (localStorage). Nothing is uploaded.

## Running it locally

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
```

`scripts/fetch-servers.mjs` and `scripts/fetch-updates.mjs` refresh `public/data/servers.json` and `public/data/updates.json`.

## Deploying

`.github/workflows/deploy.yml` builds the site and deploys it to GitHub Pages on every push to `main` and every 10 minutes, refreshing the server list and Steam news each time. In the repo settings, set **Pages → Source** to **GitHub Actions**.

## License

GPL-3.0. See [LICENSE](LICENSE).
