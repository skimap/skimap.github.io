# Offline use: the map without signal

Date: 2026-12-07. Project 3 of the agreed order: 1 vector map live (done), 2 segment surfaces (done), **3 offline**, 4 routing and sharing via chat links, 5 live group dots.

## Intent

siterkep.hu is used on the mountain as well as at home. On the mountain there is often no signal: in valleys, in cable cars, abroad without roaming. The map, the runs, the steepness colouring, the segment and descent cards, and your own position must keep working there. It has to work on every phone without an app store. That means a web app you add to the home screen, for iPhones and Androids alike.

What success looks like:
- At home on Wi‑Fi you tap "Save offline" on Kaprun. On the slope with no signal, every part of Kaprun opens at every zoom, including the cards and the blue dot.
- Without saving anything, the places you looked at recently still show when the signal drops.

## Goals

1. **Saved areas (the download button).** You can save a whole ski area for offline use, at every zoom level the map has there. The button shows the size before you download. A saved area is guaranteed to be there until you delete it.
2. **Automatic keeping.** Every map tile the app loads is kept on the phone too, so whatever you have viewed is there offline. This store has a size cap, and the oldest tiles are dropped first.
3. **The app opens offline.** The page, scripts, fonts, icons, the resort list and the run and segment numbers all load from the phone with no network.
4. **Installable.** The app can be added to the home screen on Android and iPhone, opens full-screen and has an icon. iPhones have no install prompt, so they get a short hint. Storage is requested as persistent.
5. **Honest state.** An "Offline" chip shows when there is no network. Areas that are not saved are visibly empty, never a blank map with no explanation.
6. **Updates.** When a newer tiles build exists and you are online, a saved area offers "Update (N MB)". It downloads only the files that changed.

## Non-goals

- Offline routing and sharing: that is project 4.
- Offline search beyond the 35 resorts already in `map_data.json`.
- Background downloads while the app is closed (Background Fetch is not on iPhones).
- Native apps.

## Anti-goals (failures even if it technically works)

- Online use gets slower or breaks. The online path must stay the same speed.
- Using a lot of mobile data without asking. Downloads start only on a tap; automatic keeping stores only what you already loaded.
- A saved area silently disappears. The size must be shown, and the app must ask the browser for persistent storage.
- Phone-first is the rule: every control must work at 375 px.

## Constraints and facts found

- **Hosting.** The site is on GitHub Pages. Tiles are on Cloudflare R2 at `tiles.siterkep.hu`, as PMTiles archives under versioned paths `v/<build>/…`. The basemap and hillshade have their own versioned paths. `latest.json` names the current files. R2 keeps 2 track builds.
- **How tiles load.** Every map tile goes through one place: `maplibregl.addProtocol('pmtiles', pmtilesProtocol(new Protocol()))` in `frontend/src/main.tsx` and `frontend/src/map/protocol.ts`. The archives are read with HTTP range requests. The browser Cache API cannot store partial (206) responses, so caching has to happen at the tile level, inside the protocol, and not on raw HTTP.
- **Sizes.** Basemap 507 MB and hillshade 95 MB for the whole region; surface 63 MB, segments 8 MB, segments.json 2.8 MB, plus tracks, heat and descents.json. Storing all of it on every phone is out of the question. One ski area at all zooms is estimated at 10–50 MB; the build will compute the exact figure.
- **iPhone storage.** Safari deletes a website's storage after 7 days without use, unless the site was added to the home screen. Installed apps get a large quota (a share of free disk). That is why installing is part of the flow.
- **Ski areas.** `map_data.json` has only a point per resort (35 resorts). There is no extent, so the build has to provide one.
- **Position.** GPS works without a network; the blue dot (`LocateControl`) needs no change.

## Approaches considered

- **A. Keep tiles inside the app's tile loader (chosen).** Wrap the pmtiles protocol so that every tile it returns is also stored in IndexedDB, keyed by archive URL and z/x/y. With no network, the stored tile is served. The download button walks every tile of the area's extent for each archive and zoom, through the same path. A small service worker keeps the app shell and the JSON files. No R2 or build changes beyond one small extents file.
- **B. A ready-made offline pack per ski area, built by CI.** One file per resort is a reliable download. But the build gets a new stage and R2 a second copy of everything, and automatic keeping still needs A.
- **C. Service worker caching of raw HTTP.** Ruled out: range responses (206) cannot go into the Cache API, so this would be fragile everywhere.

The owner picked "both" (download button and automatic keeping) and left the method to me. I chose A.

## Design

### Build: `offline.json`

The tiles build publishes a small `offline.json` beside `latest.json`, listed in the manifest as `offline`. For each resort in `map_data.json`:
- `bbox`: the extent of the tracks assigned to that resort, padded by 1 km. A track is assigned to the nearest resort point within 15 km. A resort with no tracks gets a 5 km box around its point.
- `bytes`: the exact download size, summed from the archives' directories (basemap and hillshade at their zooms within the bbox; tracks, heat, surface and segments at all their zooms), plus the JSON files.
- `tiles`: per archive, the list of tile IDs that exist inside the area, read from the archive directories. The download fetches exactly these, so empty and absent tiles are never probed, never count as failures and never inflate the size. Progress is tiles stored out of tiles listed. *(My call.)*
- **Zooms per archive** *(my call)*:
  - every tile ID the archive holds inside the bbox, up to the archive's own maxzoom (basemap z15, hillshade z13, tracks, heat, surface and segments z16); deeper zooms are drawn by MapLibre overzooming the stored tiles, as it does online
  - plus the basemap's region tier (z ≤ 10) inside the bbox padded by 20 km, so that zooming out offline still shows the surroundings, and towns and roads, instead of a blank map
- **Which resort a map view belongs to** *(my call)*:
  - the resort whose bbox contains the map centre; if several do, the nearest of those by resort point
  - if none does, the nearest resort point within 30 km
  - otherwise the sheet says "Zoom in on a ski area to save it"
  - a bbox is capped at 30 × 30 km around the resort point, so one huge cluster cannot become a giant download

### Frontend: the tile store

- **IndexedDB database `skimap-offline`:**
  - `tiles` store, key `<archive url>|z/x/y`. Value: the bytes, `areaKeys` (the saved areas that own the tile, empty for automatic keeping), and `lastUsed`.
  - `areas` store, keyed by resort name: manifest `version`, archive URLs, tile count, bytes, `savedAt`.
- **Archive metadata.** The pmtiles protocol answers two kinds of request: the archive's TileJSON (from its header) when a source is added, and tiles. Offline, the header and directory range reads fail, so the store also keeps each archive's TileJSON in a `meta` store, keyed by archive URL. Offline, TileJSON requests are answered from it, and tile requests are answered straight from the `tiles` store, without touching the archive. *(Answer to the builder check.)*
- **Caching protocol.** It wraps the existing `pmtilesProtocol`.
  - Online: fetch as today. Store the result in the background, never blocking the tile returned to MapLibre.
  - When the network fails, or the device is offline: serve the stored tile. With none stored, return the same "missing tile" error the protocol already uses, so MapLibre draws nothing there and stays idle.
  - Online reads are unchanged: the store is only read on failure. So online speed is unchanged.
- **Automatic keeping.** Tiles with no `areaKeys` are capped at 150 MB, oldest `lastUsed` first. A prune runs after a write batch when over the cap.
- **Saved areas.**
  - Save: list every z/x/y of each archive whose tile intersects the bbox, within that archive's zoom range. Fetch them with limited parallelism (6), store them with `areaKeys` += area, and show progress. Then fetch `descents.json`, `segments.json` and `map_data.json` into the service worker cache.
  - Cancelling or failing mid-way leaves a partial area that can be resumed: already-stored tiles are skipped.
  - Delete removes the area from `areaKeys`. A tile owned by no area becomes automatic and falls under the cap.
  - **Ownership is per tile.** `areaKeys` is a set. A shared tile (basemap or hillshade shared by neighbouring resorts) only loses the one area. Update and delete never remove a tile that another area still owns. *(My call.)*
  - **Space.**
    - Before a save, compare `bytes` with `navigator.storage.estimate()`. If it doesn't fit, say how much is needed and don't start.
    - If the phone runs out of space during a save (`QuotaExceededError`), stop, keep what was stored as a partial area, and say "Phone storage full".
    - Automatic tiles are pruned first, to make room for a save. *(My call.)*
  - **Glyphs and sprite.** A save also fetches into the service worker cache:
    - the sprite (JSON and PNG, 1× and 2×) named by the manifest
    - the glyph ranges 0–255, 256–511 and 8192–8447 (Latin, Latin Extended, punctuation) for each font stack the style uses
    - the area version's `descents.json` and `segments.json`

    These are versioned per build; the cache keeps them by URL, so the saved version's files stay. *(My call.)*
- **Versioning.**
  - The app keeps the last `latest.json` it saw. Offline it uses that one, so archive URLs match the stored tiles.
  - Online, if the manifest version differs from a saved area's version, the area shows "Update (N MB)". N is the size of the archives whose URLs changed (usually tracks, heat, surface and segments; the basemap rarely changes).
  - Updating fetches the changed archives' tiles, then removes this area's ownership from the tiles at the old URLs (deleted only when no area owns them any more).
  - R2 keeps only 2 builds. A saved area keeps working offline whatever R2 holds, because nothing is fetched. A save or update interrupted across a build change restarts against the current manifest; tiles at unchanged URLs are already stored and are skipped. *(My call.)*
- **Persistent storage.** Call `navigator.storage.persist()` on the first save, and show `navigator.storage.estimate()` usage in the offline sheet.

### Frontend: the app shell

- A service worker built with `vite-plugin-pwa` (Workbox):
  - Precache the built app (HTML, JS, CSS, icons) and `map_data.json`.
  - Network-first for `latest.json` and `offline.json`.
  - Stale-while-revalidate for `descents.json`, `segments.json`, glyph PBFs and sprites.
  - The tiles host is cross-origin; its responses get CORS `*` already.
- A web app manifest:
  - name "siterkep.hu", standalone display
  - theme colour from the app
  - 192 and 512 px icons plus a maskable icon, made from the current favicon artwork
- The service worker updates on the next launch (no "reload now" prompt); the app version is shown in the info modal.

### Frontend: UI (phones first)

- **Offline button** in the top bar, a download/cloud icon beside "locate". It opens a bottom sheet:
  - **This area:** the resort nearest the map centre (within the extents), with its size: "Kaprun · 23 MB · Save offline". It turns into progress ("Saving… 41%", with Cancel), then "Saved ✓ · Update (4 MB)" when out of date.
  - **Saved areas:** a list with size and date, plus Update and Delete. Delete asks for confirmation.
  - **Storage:** "Using 140 MB on this phone".
  - **Install hint:** on iPhone Safari when not installed, "Add to Home Screen so saved areas are kept: Share → Add to Home Screen". On Android, an "Install app" button from `beforeinstallprompt`.
  - The sheet closes on the back button (`useBackClose`).
- **Offline chip.** When `navigator.onLine` is false, or a tile fetch fails for network reasons, a small chip under the top bar reads "Offline · saved map". Tapping it opens the offline sheet.
- **Strings** in Hungarian and English, through the existing `i18n` table and `format()`.

## Testing

- **Unit (vitest, `fake-indexeddb`):**
  - the caching protocol: online stores; offline serves; nothing stored gives the missing-tile error
  - the tile listing for a bbox and zoom range
  - the automatic cap and pruning
  - area save, resume and delete, including ownership
  - the update diff by changed archive URLs
- **Python:** `offline.json` extents and byte counts on a small fixture, plus the manifest key.
- **e2e (Playwright Chromium):**
  1. Save the Kaprun area on the surface site, then `context.setOffline(true)`.
  2. Reload: the app opens, the map shows tiles at z13–16 inside the area, a segment card opens, and the offline chip shows.
  3. Outside the area the map is empty and the chip still shows.
  4. Automatic keeping: browse online, go offline, and the browsed view still renders.
  5. Both phone and desktop viewports.
- iPhone Safari can't be tested here. The owner checks one install-and-airplane-mode run on an iPhone and on an Android.

## Left to the builder

- The icon artwork details, and the exact chip and sheet styling within the current design language.
- The internal module layout under `frontend/src/offline/`.
- The exact Workbox configuration, within the strategies above.
