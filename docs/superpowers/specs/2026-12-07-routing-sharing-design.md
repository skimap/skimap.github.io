# Routing and sharing through chat links

Date: 2026-12-07. This is project 4 of the agreed order: 1 vector map (done), 2 segment surfaces (done), 3 offline (built, PR pending), **4 routing and sharing via chat links**, 5 live group dots.

The owner asked for this project and then said they would be unavailable, with "Carry on with the remaining projects". Every decision below is therefore my call, marked as such where it matters. The owner reviews it afterwards.

## Intent

On the mountain, people want to know three things: how to get from here to there, how long it takes, and how to tell friends where to meet. The owner named these use cases:
- meeting up with friends
- more effective communication
- the fastest route from A to B
- the last run before the lifts close
- the final run home after the lifts close

The sharing decision was already made (option A): share pins, routes and arrival times as links through existing chat apps, with no server. Live group positions are project 5.

What success looks like: at the top of a lift you tap "Route", tap the hut where friends are, and see "18 min, 2 lifts, arrive 14:22", drawn on the map. Then you tap Share, pick WhatsApp, and your friends open a link that shows the hut and your arrival time. They can tap "Route from me" to see their own way there.

## Goals

1. **Routes from real tracks.** The network is the lifts plus the descents people actually skied (the phone GPS tracks). That way a route only uses ways someone really took. Times are measured descent durations; steepness is the measured maximum.
2. **Route options:**
   - Fastest.
   - Easier: avoid descents steeper than a chosen colour (blue only, or up to red).
   - No lifts: for after closing, downhill and short walks only.
3. **Clock awareness.** You set a "lifts close at" time (default 16:00, remembered). The route shows when you board each lift. A boarding after closing is flagged, with a one-tap switch to the no-lifts route.
4. **Sharing without a server.** Links carry everything in the URL:
   - a pin with a label and an optional time ("Meet here 14:30")
   - a route (from, to, mode)
   - "my arrival" (a pin at the destination with the arrival time)

   The phone's share sheet sends them (WhatsApp, Messenger, SMS). The copy fallback is the existing share button.
5. **Opening a link** shows the pin or route. It offers "Route from me", which computes from the receiver's GPS position.
6. **Offline.** Routing works with no signal wherever the area is saved: the network file is saved with the area, like the segment numbers.

## Non-goals

- Live positions (project 5).
- Turn-by-turn voice guidance.
- Lift opening hours or queue data. There is no source, so the closing time is set by hand.
- Routing on unmapped off-piste: the network is only what was recorded.

## Anti-goals

- A route that sends a blue-run skier down a black: the easier modes must use measured steepness, and a route with unknown steepness never passes an "easier" filter.
- A route drawn as straight lines across the mountain: each part is drawn along the real recorded descent or lift line.
- Breaking anything that works: the map, the cards and offline all stay as they are.
- Phone-first: every control must work at 375 px.

## Facts found

- `points.csv` from the renderer has every descent's points with timestamps (columns `d,lon,lat,ele,t`). `descents.json` has 3,198 descents with `dur` (s), `len`, `max` and `avg` steepness (%).
- `json/lifts/lifts.geojson` has 1,609 lifts from OpenSkiData: name, `liftType`, LineString. OSM draws aerialways upwards, so the first point is the bottom.
- Probe on the real data: 85% of descents start within 100 m of a lift top and end within 100 m of a lift bottom (88% at 200 m). A descent-and-lift network is viable.
- The address already carries the view as `#zoom/lat/lon[/heat]` (`frontend/src/map/hash.ts`).

## Approaches considered

- **A. A network of lifts and recorded descents (chosen).** Nodes are lift bottoms and tops, plus clusters of descent ends that are near no lift. Edges are lifts (up) and descents (down), aggregated per node pair. It is simple and robust, and every edge is something people did. The cost is granularity: a route starts or ends at a node, or partway along one descent.
- **B. A network of segment surfaces (project 2).** Finer, but the segments only carry junction names, not coordinates. Connectivity between segment areas and lifts is unproven, and segments exist only where several passes overlap.
- **C. OSM pistes.** These are official, but they ignore the measured steepness (the site's premise), and the run geometry is often coarse.

My call: A. B can refine the drawn line later.

## Design

### Build: `routes.json`

The tiles build gains an optional routes stage (a failure publishes without it), after the vectors. It writes `routes.json` under `v/<version>/`, with manifest key `routes`. It is built from `points.csv`, `descents.json` and `lifts.geojson`.

- **Nodes:**
  - every lift's bottom (`L<i>b`) and top (`L<i>t`)
  - descent starts and ends farther than 150 m from any lift end, clustered greedily at 150 m into nodes `N<k>` at the cluster mean
- **Snapping:**
  - a descent start snaps to the nearest lift top within 150 m, else to its cluster
  - a descent end snaps to the nearest lift bottom within 150 m, else to its cluster
- **Lift edges:** bottom → top. Time = 60 s boarding plus length ÷ speed. Speed by `liftType`:

  | liftType | speed |
  |---|---|
  | chair_lift | 2.3 m/s |
  | gondola, cable_car | 5 m/s |
  | drag_lift, t-bar, j-bar, platter, rope_tow | 2.5 m/s |
  | magic_carpet | 0.8 m/s |
  | funicular | 6 m/s |
  | other | 2.5 m/s |

  Each lift edge also carries its name, type, and geometry rounded to 5 decimals.
- **Ski edges:** one per (from, to) node pair with from ≠ to, aggregated over its descents:
  - `time`: median `dur`
  - `max`: median of `max`
  - `avg`: median of `avg`
  - `n`: the number of descents
  - geometry: the descent with the median duration, simplified to 10 m (Douglas–Peucker), rounded to 5 decimals
  - `grade`: the colour of `max`, using the site's existing steepness-to-colour thresholds

  A descent with no duration or no points is skipped.
- **Walk edges:** between any two nodes within 150 m of each other, both directions. Time = distance ÷ 1 m/s. These connect neighbouring lift stations and clusters.
- **Format** *(my call)*: `{"format": 1, "nodes": [[lon, lat], …], "ids": ["L12b", …], "edges": [[from, to, kind, time_s, max, avg, n, name, geomIndex], …], "geoms": [[[lon, lat], …], …]}`. The node and edge arrays keep it compact. `kind` is 0 for a lift, 1 for ski, 2 for walk. `max` and `avg` are null for lifts and walks. Walk edges need no geometry (geomIndex −1). `name` is the lift name, or the matched run name if one is known, else null.

### Frontend: the router

- `loadRoutes(manifest)` fetches `routes.json`, the same way as segment stats.
- **Snapping a point:**
  - the nearest node within 300 m, or
  - the nearest point on a ski edge's geometry within 100 m, if that is closer

  On an edge, the route uses the rest of that edge from the point (time pro rata by distance along). As a destination, it uses the part from the edge's start to the point.
- **Dijkstra on time.** Modes:
  - `fastest`
  - `blue` (ski edges whose typical grade ≤ the blue limit; changed 2026-12-07 at the owner's word from the edge's `max`, which one steep pitch or a GPS spike inflates. The typical grade is the 80th percentile, by length, of the grade over 50 m stretches: `typ`, the tenth edge field; builds without it fall back to `max`)
  - `red` (≤ the red limit)
  - `nolifts` (no lift edges)

  The limits come from the site's grade thresholds. An easier mode skips ski edges with null `max`.
- **Result:** steps (lift / ski / walk with name, time, and max steepness for ski), total time, number of lifts, the steepest part, the departure and arrival clock times, and each lift's boarding time.
- **Closing:**
  - the closing time is stored in `localStorage`, default "16:00"
  - a lift boarded after it flags the step
  - the result then offers "Route without lifts"
- **No route** gives a clear message: "No recorded way from here to there". It also covers unreachable or out-of-network points ("Start is more than 300 m from any recorded run or lift").

### Frontend: sharing

- **Link format** *(my call)*: query parameters before the existing view hash, which keeps every old link working: `https://siterkep.hu/?pin=47.20510,12.69120&label=Meet%20here&at=14:30#15/47.20510/12.69120`. The parameters:
  - `pin=lat,lon`, with an optional `label` (up to 60 characters, plain text) and optional `at=HH:MM`
  - `from=lat,lon&to=lat,lon&mode=fastest|blue|red|nolifts`, for a route
  - "my arrival" is a pin at the destination, with `label=<name or "I'll be here">` and `at=<arrival>`
- **Share** uses `navigator.share({title, text, url})` where available (the phone share sheet). Otherwise it copies to the clipboard, like the existing share control. The text reads, for example, "Meet here at 14:30 — siterkep.hu".
- **Opening a link:**
  - the map shows the pin, with a small card: label, time, "Route from me"
  - or it shows the route and its summary
  - "Route from me" uses the GPS position (the existing `LocateControl` logic). If the position is not available, it asks you to tap your start on the map.
- **Labels are plain text:** escaped, never parsed as HTML or a URL.

### Frontend: UI (phones first)

- A **Route** button in the top bar (the button row on phones), opening a bottom sheet:
  - **From:** "My location" (default) or "Tap the map"
  - **To:** "Tap the map", prefilled when a pin is open
  - **Mode** chips: Fastest · Blue · Red · No lifts
  - **Lifts close at:** a time input
  - **Result:** "18 min · 2 lifts · arrive 14:22", then the step list, then "Share route" and "Share my arrival"
- **Map:**
  - the route as a thick casing line along the step geometries, lifts dashed
  - start and end markers
  - shared pins as markers
  - tapping the map while picking sets the point, and does not open descent or segment cards
- The sheet closes on the back button (`useBackClose`).
- **Strings** go into the i18n table in Hungarian and English.

### Offline

- A save caches `routes.json` with the area (the same path as `descents.json` and `segments.json`).
- The service worker treats it like `segments.json` (stale-while-revalidate, `skimap-assets`).
- `pruneAssetCache` keeps it for the current and the saved builds.
- `offline.json`'s `json` sizes include it.

## Testing

- **Python:**
  - the routes builder on a small fixture: snapping, clustering, lift direction and time, ski aggregation (median), walk edges, format
  - the build integration, including the optional-stage failure
- **vitest:**
  - snapping: a node, an edge partway, too far
  - Dijkstra: the fastest, each easier mode excluding steep and unknown edges, no lifts
  - boarding times and the closing flag
  - the share-link encode and parse round trip, rejecting bad values, label escaping
  - the sheet body states
- **e2e (Playwright, phone and desktop):**
  - on the e2e site with a `routes.json`, plan a route between two points at Kaprun; the summary shows, and the route line renders
  - open a pin link: the pin card shows, and "Route from me" with a mocked geolocation gives a route
  - offline: after saving Kaprun, a route still computes

## Left to the builder

- The styling of the route line, markers and cards within the current design language.
- The internal module layout under `frontend/src/route/`.
