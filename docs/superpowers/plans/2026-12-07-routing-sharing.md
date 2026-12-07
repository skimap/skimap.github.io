# Routing and Sharing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Plan routes over lifts and recorded descents, with times and lift-closing awareness, and share pins, routes and arrival times as plain links through chat apps.

**Architecture:** The tiles build adds `routes.json`, a compact graph of lift and descent edges between lift stations and descent-end clusters. The browser loads it like the segment numbers, routes with Dijkstra on time (fastest, blue, red, no lifts), and draws the steps along their real geometry. Links carry pins and routes in URL query parameters before the existing view hash; the phone share sheet sends them.

**Tech Stack:** Python 3.13 (build), React 18 + TypeScript + MapLibre 5.24.1 + Tailwind (frontend), vitest, Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-07-routing-sharing-design.md`

## Global Constraints

- Snap radius for descent ends to lift ends: 150 m; descent-end clustering: 150 m; walk edges between nodes within 150 m at 1 m/s, both directions.
- Lift time: 60 s boarding + length ÷ speed; speeds (m/s): chair_lift 2.3; gondola, cable_car 5; drag_lift, t-bar, j-bar, platter, rope_tow 2.5; magic_carpet 0.8; funicular 6; anything else 2.5. Lift direction: the LineString's first point is the bottom.
- Ski edges aggregate descents per (from, to) node pair, from ≠ to: time = median `dur`, `max` = median `max`, `avg` = median `avg`, `n` = count; geometry = the median-duration descent simplified to 10 m; coordinates rounded to 5 decimals.
- Grade limits (the site's): blue `max` ≤ 25 %, red ≤ 40 %, black above. Easier modes skip ski edges whose `max` is null.
- Point snapping in the browser: nearest node within 300 m, or nearest point on a ski edge within 100 m when that is closer.
- Lifts-close default "16:00", kept in `localStorage` key `skimap-lifts-close`.
- Share links: `?pin=lat,lon[&label=…][&at=HH:MM]` or `?from=lat,lon&to=lat,lon&mode=fastest|blue|red|nolifts`, before the existing `#zoom/lat/lon` hash; coordinates with 5 decimals; labels at most 60 characters, plain text, never rendered as HTML.
- Every new UI string in `STRINGS` (`hu` and `en`) through `format()`; phones first at 375 px; existing map, cards and offline behaviour unchanged.
- Never touch R2 or its credentials.

## Review Focus

1. **A start or destination off the network** (in a valley car park, 2 km away): a clear message, never a silent empty route or a straight line. Pinned by Task 2.
2. **An easier mode with no possible route** (only a black descent connects): "no blue route" with the option of the fastest route, never a route that includes the black. Pinned by Task 2 and Task 4.
3. **A malformed or hostile link** (`pin=999,abc`, a 5 KB label, `<script>` in the label): ignored or truncated and shown as plain text; the map still opens. Pinned by Task 3 and Task 5.
4. **Routing while offline** with Kaprun saved: works, because `routes.json` is saved with the area. Pinned by Task 4 and Task 6.
5. **Picking a point taps a descent or segment line**: picking wins, no card opens. Pinned by Task 4.

---

### Task 1: `routes.json` in the tiles build

**Files:**
- Create: `tools/routes.py`, `tests/test_routes.py`
- Modify: `tools/build_tiles.py` (after `build_vectors`, beside the surface stage), `tools/upload_r2.py` (`routes: NotRequired[str]`), `tools/offline_index.py` (`json` sizes include `routes`), `tests/test_build_tiles.py`

**Interfaces:**
- Produces `build_routes(points_csv: Path, descents_json: Path, lifts_geojson: Path, out: Path) -> Path` writing:
  ```json
  {"format": 1, "nodes": [[lon, lat], ...], "ids": ["L12b", "L12t", "N0", ...],
   "edges": [[from, to, kind, time_s, max, avg, n, name, geom], ...], "geoms": [[[lon, lat], ...], ...]}
  ```
  `kind`: 0 lift, 1 ski, 2 walk. Lift: `max`/`avg` null, `n` 0, `name` the lift name or null. Ski: `name` null. Walk: `max`/`avg`/`name` null, `n` 0, `geom` −1. `time_s` integer seconds; `max`/`avg` one decimal.
- `files['routes']` in `build_tiles.main`, published as `v/<version>/routes.json`, manifest key `routes`.

- [ ] **Step 1: Write the failing tests** (tiny fixtures: two lifts, a handful of descents in a points CSV `d,lon,lat,ele,t` and a descents JSON list with `id,dur,max,avg`):
  - `test_descent_snaps_to_lift_top_and_bottom_within_150_m` (start 120 m from L0 top, end 80 m from L1 bottom → one ski edge L0t→L1b).
  - `test_far_descent_ends_cluster_into_nodes` (two ends 100 m apart, 400 m from any lift → one `N` node).
  - `test_lift_edge_bottom_to_top_with_type_speed` (a 1150 m chair lift → time 60 + 500 = 560 s; a gondola of 1000 m → 260 s; unknown type 2.5 m/s).
  - `test_ski_edges_aggregate_by_median` (three descents L0t→L1b with dur 300/360/900 → time 360, n 3, geometry from the 360 s descent).
  - `test_walk_edges_join_nodes_within_150_m` (L0b and L1b 100 m apart → walk edges both ways, 100 s).
  - `test_descent_ending_where_it_started_is_dropped` and `test_descent_without_duration_is_skipped`.
  - `test_build_publishes_routes` and `test_routes_stage_failure_still_publishes` in `tests/test_build_tiles.py` (the lifts file comes from `json/lifts/lifts.geojson`; when it is missing the stage prints `warning: routes stage skipped: no lifts.geojson` and publishes the rest).
  - `test_offline_index_counts_routes_json` (offline.json `json.routes` = file size).
- [ ] **Step 2: Run** `python -m pytest tests/test_routes.py -q` → FAIL (module not found).
- [ ] **Step 3: Implement `tools/routes.py`** with numpy distances in metres (equirectangular at the point's latitude); greedy clustering in input order; Douglas–Peucker via `shapely` `simplify` on metre-projected coordinates. Wire the stage in `build_tiles.main` as an optional stage (`warning: routes stage failed, publishing without routes: …` on exception).
- [ ] **Step 4: Run** `bash /tmp/claude-0/s/548310603789/scratchpad/pysuite.sh` → all pass. Then on real data: `python -c "from pathlib import Path; from tools.routes import build_routes; build_routes(Path('build/tiles/tracks/points.csv'), Path('build/tiles/tracks/descents.json'), Path('json/lifts/lifts.geojson'), Path('/tmp/claude-0/s/548310603789/scratchpad/routes.json'))"` → report node/edge counts, file size (target < 3 MB) and run time in the report.
- [ ] **Step 5: Commit** `git add tools tests && git commit -m "Tiles build: routes.json graph of lifts and recorded descents"`

---

### Task 2: The router

**Files:**
- Create: `frontend/src/route/graph.ts`, `frontend/src/route/graph.test.ts`
- Modify: `frontend/src/map/manifest.ts` (`routes?: string`; `PathKey` gains `'routes'`)

**Interfaces:**
- Consumes: `routes.json` (Task 1 format), `tileUrl(m, 'routes')`.
- Produces:
  ```ts
  export type Mode = 'fastest' | 'blue' | 'red' | 'nolifts';
  export const GRADE_LIMIT = {blue: 25, red: 40};          // % max steepness
  export interface RouteGraph { /* parsed routes.json plus adjacency */ }
  export function parseRoutes(json: unknown): RouteGraph;   // throws on a wrong format
  export function loadRoutes(url: string, fetchFn?: typeof fetch): Promise<RouteGraph>; // cached per url
  export type LatLon = [number, number];
  export type Snap = { node: number; dist: number } | { edge: number; frac: number; dist: number };
  export function snap(g: RouteGraph, p: LatLon): Snap | null;  // null: farther than 300 m / 100 m
  export interface Step { kind: 'lift' | 'ski' | 'walk'; name: string | null; time: number; max: number | null;
      coords: [number, number][]; startOffset: number; /* seconds from departure */ }
  export type RouteResult = { ok: true; steps: Step[]; total: number; lifts: number; steepest: number | null }
      | { ok: false; reason: 'start-off-network' | 'end-off-network' | 'no-route' };
  export function route(g: RouteGraph, from: LatLon, to: LatLon, mode: Mode): RouteResult;
  export function boardings(r: RouteResult & {ok: true}, depart: Date): { step: number; at: Date }[];
  export function liftsCloseFlag(r: RouteResult & {ok: true}, depart: Date, close: string /* "HH:MM" */): number[]; // step indices boarded after closing
  ```
  A partial edge's `coords` are cut at the snapped point; its time is pro rata by distance along.

- [ ] **Step 1: Write the failing tests** on a hand-made graph (nodes A..F, a lift, a blue ski edge, a black ski edge with a shorter time, a ski edge with `max` null, a walk edge):
  - `fastest takes the black when it is quicker`; `blue avoids the black and the unknown`; `red allows red, not black`.
  - `no route in blue reports no-route` (only the black connects) — Review Focus 2.
  - `nolifts never uses a lift`.
  - `snap prefers a point on an edge 30 m away over a node 200 m away`; `start 2 km away is start-off-network` — Review Focus 1.
  - `a start partway down an edge uses the rest of it pro rata` (frac 0.5 of a 300 s edge → 150 s).
  - `boardings and the closing flag` (depart 15:30, a lift step at +20 min, close "15:45" → flagged).
  - `parseRoutes rejects format 2`.
- [ ] **Step 2: Run** `cd frontend && npx vitest run src/route` → FAIL.
- [ ] **Step 3: Implement** with a binary-heap Dijkstra over adjacency arrays built once in `parseRoutes`; snapping by a linear scan (the graph is small).
- [ ] **Step 4: Run** `cd frontend && npx vitest run && npx tsc --noEmit` → pass. Also time `route()` on the real `routes.json` from Task 1 (a node script with `tsx` or a vitest bench-free test reading `/tmp/claude-0/s/548310603789/scratchpad/routes.json` when present): report ms per route (target < 50 ms).
- [ ] **Step 5: Commit** `git add frontend/src/route frontend/src/map/manifest.ts && git commit -m "Router: Dijkstra over lifts and recorded descents with easier modes and lift closing"`

---

### Task 3: Share links

**Files:**
- Create: `frontend/src/route/share.ts`, `frontend/src/route/share.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface PinLink { kind: 'pin'; at: LatLon; label: string | null; time: string | null }  // time "HH:MM"
  export interface RouteLink { kind: 'route'; from: LatLon; to: LatLon; mode: Mode }
  export type SharedLink = PinLink | RouteLink;
  export function parseShared(search: string): SharedLink | null;          // location.search
  export function sharedUrl(base: string, link: SharedLink, hash: string): string; // base = origin + pathname
  export function shareText(link: SharedLink, t: (k: string) => string): string;
  export async function shareLink(url: string, text: string): Promise<'shared' | 'copied' | 'failed'>; // navigator.share, else clipboard
  export function clearShared(): void;  // removes the query from the address (history.replaceState), keeps the hash
  ```

- [ ] **Step 1: Write the failing tests:** round trip of a pin with label and time, and of a route per mode; coordinates written with 5 decimals; `pin=999,abc` → null; `pin=47.2,12.6&at=25:99` → pin with `time` null; a 5 000-character label truncated to 60; a label with `<script>` returned verbatim as text (rendering escapes it) — Review Focus 3; `mode=xyz` → null; unknown parameters ignored; `shareLink` uses `navigator.share` when present, falls back to the clipboard, and reports `failed` when both throw; an `AbortError` from `navigator.share` (the person closed the share sheet) returns `'failed'` without copying.
- [ ] **Step 2: Run** `cd frontend && npx vitest run src/route/share.test.ts` → FAIL.
- [ ] **Step 3: Implement** with `URLSearchParams`.
- [ ] **Step 4: Run** `cd frontend && npx vitest run && npx tsc --noEmit` → pass.
- [ ] **Step 5: Commit** `git add frontend/src/route/share.ts frontend/src/route/share.test.ts && git commit -m "Share links for pins and routes"`

---

### Task 4: Route sheet, map drawing and offline

**Files:**
- Create: `frontend/src/components/RouteControl.tsx`, `frontend/src/components/RouteSheet.tsx`, `frontend/src/components/RouteSheet.test.tsx`, `frontend/src/map/routeLayer.ts`, `frontend/src/map/routeLayer.test.ts`
- Modify: `frontend/src/components/SkiMap.tsx`, `frontend/src/components/MapView.tsx` (map taps while picking), `frontend/src/i18n.tsx`, `frontend/src/offline/areas.ts` (save caches `routes` JSON; `pruneStaleAssets`/`pruneAssetCache` keep it), `frontend/vite.config.ts` (`routes.json` → the `skimap-assets` StaleWhileRevalidate route)

**Interfaces:**
- Consumes: Task 2 (`loadRoutes`, `route`, `boardings`, `liftsCloseFlag`, `Mode`, `RouteResult`), `tileUrl(m, 'routes')`, the existing `useBackClose`, `BottomSheet`, locate logic in `frontend/src/map/locate.ts`.
- Produces: `RouteBody` (pure, props-driven, exported for tests); `routeLayer.ts`: `setRoute(map, result | null)`, `setPins(map, pins: {at: LatLon; label: string | null}[])`, with source ids `route` and `pins`; `RouteSheet` props `{map, manifest, open, onClose, initial?: {from?: LatLon; to?: LatLon; mode?: Mode}}`; `SkiMap` holds a `picking: 'from' | 'to' | null` state passed to `MapView`, which hands the tapped lat/lon to the sheet and suppresses the descent and segment cards while picking (Review Focus 5).

Behaviour:
- Button in the top bar's button row (phones: second row), `aria-label` `t('route.open')`, a route icon, only when `manifest.routes` exists.
- Sheet: From ("My location" default, or "Tap the map"), To ("Tap the map"), mode chips Fastest / Blue / Red / No lifts, "Lifts close at" `<input type="time">` (default from `localStorage` `skimap-lifts-close` or "16:00", saved on change). The route recomputes when inputs change.
- Result: `route.summary` ("{min} min · {lifts} lifts · arrive {time}"), then steps (lift: name or "Lift", minutes, board time; ski: "Descent", minutes, steepest %; walk: "Walk", minutes); flagged boardings show `route.closed` and a "Route without lifts" button. Failure reasons map to `route.startOff`, `route.endOff`, `route.none`; in an easier mode `route.none` also offers "Show fastest".
- Map: route as a 6 px line with casing, ski steps coloured by their grade colour, lifts dashed, walks dotted; start/end markers. Cleared when the sheet closes.
- Offline: a saved area also caches the manifest's `routes` URL; `pruneAssetCache` keeps `routes.json` for the current and saved builds; the service worker treats `routes.json` like `segments.json`.

Strings (en / hu): `route.open` Route / Útvonal · `route.title` Route / Útvonal · `route.from` From / Honnan · `route.to` To / Hová · `route.myLocation` My location / Saját helyzetem · `route.tapMap` Tap the map / Koppints a térképre · `route.fastest` Fastest / Leggyorsabb · `route.blue` Blue / Kék · `route.red` Red / Piros · `route.nolifts` No lifts / Felvonó nélkül · `route.close` Lifts close at / A felvonók zárnak · `route.summary` {min} min · {lifts} lifts · arrive {time} / {min} perc · {lifts} felvonó · érkezés {time} · `route.lift` Lift / Felvonó · `route.ski` Descent / Lesiklás · `route.walk` Walk / Gyaloglás · `route.board` board {time} / beszállás {time} · `route.closed` after closing / zárás után · `route.withoutLifts` Route without lifts / Útvonal felvonó nélkül · `route.showFastest` Show fastest / Leggyorsabb mutatása · `route.startOff` Start is more than 300 m from any recorded run or lift / A kiindulás több mint 300 m-re van minden rögzített pályától és felvonótól · `route.endOff` Destination is more than 300 m from any recorded run or lift / A cél több mint 300 m-re van minden rögzített pályától és felvonótól · `route.none` No recorded way from here to there / Nincs rögzített út innen oda · `route.noLocation` Your position is not available: tap your start on the map / A helyzeted nem érhető el: koppints a kiindulásra a térképen

- [ ] **Step 1: Write the failing tests:** `RouteSheet.test.tsx` with `renderToStaticMarkup(<RouteBody …/>)`: a result renders `18 min · 2 lifts · arrive 14:22`; a flagged boarding renders `after closing` and the without-lifts button; each failure reason renders its text; blue `no-route` renders Show fastest; Hungarian summary. `routeLayer.test.ts`: `routeFeatures(result)` (pure helper behind `setRoute`) gives one feature per step with `kind` and `grade` properties. `areas.test.ts`: a save caches the `routes` URL; `pruneAssetCache` keeps a saved build's `routes.json`.
- [ ] **Step 2: Run** `cd frontend && npx vitest run src/components/RouteSheet.test.tsx src/map/routeLayer.test.ts src/offline/areas.test.ts` → FAIL.
- [ ] **Step 3: Implement** the components, layer, picking, strings, offline and service-worker changes.
- [ ] **Step 4: Run** `cd frontend && npx vitest run && npx tsc --noEmit && npm run build && node scripts/check-pwa.mjs` → pass; then the existing e2e on `/tmp/claude-0/s/548310603789/scratchpad/e2e-site-offline` → OK phone, OK desktop, OK offline phone, OK offline desktop.
- [ ] **Step 5: Commit** `git add frontend && git commit -m "Route sheet: plan over lifts and descents, draw the route, keep it offline"`

---

### Task 5: Pins, shared links and the share buttons

**Files:**
- Create: `frontend/src/components/PinCard.tsx`, `frontend/src/components/PinCard.test.tsx`
- Modify: `frontend/src/components/SkiMap.tsx`, `frontend/src/components/RouteSheet.tsx` (Share route / Share my arrival), `frontend/src/map/routeLayer.ts` (pins), `frontend/src/i18n.tsx`

**Interfaces:**
- Consumes: Task 3 (`parseShared`, `sharedUrl`, `shareText`, `shareLink`, `clearShared`), Task 4 (`RouteSheet` `initial`, `setPins`), the map's current hash (`window.location.hash`).

Behaviour:
- On start, `parseShared(location.search)`: a pin → fly to it (z15), draw it, open `PinCard` (label as text, `at` time, buttons "Route from me" and "Close"); a route → open the route sheet with `initial` from/to/mode. Then `clearShared()` so a reload or a later share of the view does not repeat it.
- "Route from me" opens the route sheet with From = My location and To = the pin.
- Long-press (500 ms) or right-click on the map drops a pin there and opens `PinCard` with a label input (max 60) and a time input, and a "Share pin" button.
- Route sheet: "Share route" → `sharedUrl` with `{kind: 'route', from, to, mode}`; "Share my arrival" → `{kind: 'pin', at: to, label: t('pin.arrival'), time: arrival}`. Results `copied` show the existing "Link copied" toast text; `failed` shows nothing.
- Strings (en / hu): `pin.title` Pin / Jelölő · `pin.routeFromMe` Route from me / Útvonal tőlem · `pin.share` Share pin / Jelölő megosztása · `pin.label` Label / Felirat · `pin.time` Time / Időpont · `pin.arrival` I'll be here / Itt leszek · `pin.meetText` {label} at {time} / {label} {time}-kor · `route.share` Share route / Útvonal megosztása · `route.shareArrival` Share my arrival / Érkezésem megosztása · `pin.close` Close / Bezárás

- [ ] **Step 1: Write the failing tests:** `PinCard.test.tsx`: label and time render; a label `<script>alert(1)</script>` renders escaped (`&lt;script&gt;`) — Review Focus 3; without a time only the label shows; Hungarian strings. A `SkiMap`-free pure helper `initialFromLink(link)` (in `PinCard.tsx` or `share.ts`) returning what to open, tested for pin and route links.
- [ ] **Step 2: Run** `cd frontend && npx vitest run src/components/PinCard.test.tsx` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `cd frontend && npx vitest run && npx tsc --noEmit` → pass.
- [ ] **Step 5: Commit** `git add frontend && git commit -m "Pins and share links: open shared pins and routes, share route and arrival"`

---

### Task 6: End-to-end routing and sharing

**Files:**
- Modify: `frontend/e2e/smoke.mjs`

- [ ] **Step 1: Prepare the site** (not committed): `cp -r /tmp/claude-0/s/548310603789/scratchpad/e2e-site-offline /tmp/claude-0/s/548310603789/scratchpad/e2e-site-routes`, build `routes.json` from `/tmp/claude-0/s/548310603789/scratchpad/kaprun-points.csv`, the matching descents from `build/tiles/tracks/descents.json` and `json/lifts/lifts.geojson` into its version folder, set `routes` in its `latest.json`, and re-run `python -m tools.offline_index` on it so `json.routes` is counted.
- [ ] **Step 2: Add a `routing` scenario**, per viewport, only when the manifest has `routes`:
  1. At Kaprun, open the route sheet, choose From "Tap the map" and tap a lift bottom node, To "Tap the map" and tap a node reachable from it (pick both from `routes.json` in Node: a lift bottom and the far end of a ski edge from that lift's top); the summary text matches `/\d+ min · \d+ lifts? · arrive \d\d:\d\d/` and the `route` source has features.
  2. Tapping the map while picking opens no descent or segment card.
  3. Open `/?pin=<lat>,<lon>&label=Meet%20%3Cb%3Ehere%3C%2Fb%3E&at=14:30#15/<lat>/<lon>`: the pin card shows the label as text (no `<b>` element), `14:30`, and the address no longer has the query; with geolocation mocked to the start node, "Route from me" yields a summary.
  4. Open `/?pin=999,abc#14/47.2/12.69`: the map opens normally, no pin card, no page error.
  5. Offline: in the offline scenario's context after saving Kaprun, open the route sheet and get a summary.
  Prints `OK routing <viewport>`.
- [ ] **Step 3: Run** `cd frontend && node e2e/smoke.mjs --site /tmp/claude-0/s/548310603789/scratchpad/e2e-site-routes --out /tmp/claude-0/s/548310603789/scratchpad/shots` → OK phone, OK desktop, OK offline phone, OK offline desktop, OK routing phone, OK routing desktop; then `--site …/e2e-site` → routing skipped, the rest OK.
- [ ] **Step 4: Commit** `git add frontend/e2e/smoke.mjs && git commit -m "e2e: plan a route, open shared pins and bad links, route offline"`
