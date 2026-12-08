# Follow a route on the slope — design

Project 1 of two. Project 2, the group layer (send a route to the group, "meet here", per-person
ETAs), builds on this one and gets its own design.

## Intent

The planner can now find a way across the official run network. A skier still has to read the
whole step list while standing on the slope, gloves on, in glare. The owner wants the site useful
for **solo skiers and groups** this season. Following a route from your own dot is the shared core:
a solo skier uses it directly, and the group features later reuse it.

Success: a skier taps **Go** at the top, puts the phone away, and at every junction one glance
says what to do next. If they take a different turn, the route quietly fixes itself.

## Goals

- **Go** on a planned route starts following. The map follows the location dot, and the route
  sheet shrinks to a one-line "next" bar:
  ```
  ┌──────────────────────────────────────┐
  │ ↓ 18 · 1.2 km · ≈28%        ⏱ 9 min  │
  │ then: Lift "Kreischberg 6er"     ✕   │
  └──────────────────────────────────────┘
  ```
  - **Line 1, the current step:**
    - its icon (↓ ski, ↑ lift, walker);
    - its name (run label, lift name, or the unnamed-run text);
    - the distance left on it;
    - its grade, with "≈" when estimated.

    Remaining time to the destination is on the right.
  - **Line 2:** the next step, prefixed "then:", and ✕ to stop.
  - Tapping the bar opens the full route sheet. Following continues underneath.
- **Progress.** The dot's position along the route decides the current step. It only moves
  forward unless a re-route resets it.
- **Automatic re-route.** The skier counts as off the route after about **40 m off for about
  15 s**. The site then re-routes from the dot to the same destination, with the same mode
  (fastest, blue or red) and the same no-lifts setting. There is no button.
  - Fixes with an accuracy worse than **50 m** are ignored for this rule.
  - A re-route that finds no way keeps the old route on screen and says so in the bar; it tries
    again on the next good fix.
- **Arrival.** Within **30 m** of the destination, the bar says "Arrived", then following ends
  after a few seconds.
- **Stop.** ✕ stops following. So does the phone's back button: the first back stops following
  and leaves the route planned and drawn.
- **Works offline.** The router and its data are already in the phone, so a route keeps updating
  without signal wherever the offline area holds routes.json.
- **Phones first.**
  - The bar sits at the bottom, one thumb reach, at least 44 px high.
  - Big type on a solid background, readable in glare.
  - It must not cover the dot. The map keeps the dot above the bar.

## Non-goals

- Spoken or vibrating turn-by-turn. A possible later add-on.
- Background tracking with the screen off. The web can't reliably do it; following works while
  the page is open.
- Groups. Project 2.
- Lift queue times or live lift status.

## Anti-goals

This is a failure even if it technically works:

- A bar that jumps between steps or flickers re-routes when GPS wobbles at a junction.
- Draining the battery noticeably faster than the location dot alone does today.
- Taking the map away. The skier must still be able to pan, look around and come back.

## Constraints

- The route already comes from `route()` in frontend/src/route/graph.ts, on the phone, in about
  12 ms on the real graph. Steps carry `coords`, `time`, `startOffset`, `grade`, `est`, `name`,
  `kind`, `run` and `runGrade`.
- Location today:
  - The locate button uses MapLibre's GeolocateControl, with modes off, follow, shown and error.
  - The route sheet asks for one position with `getCurrentPosition`.
  - The live group runs its own `watchPosition`.
- The sheet model (frontend/src/components/sheets.ts) allows one sheet at a time. A covered
  route stays drawn. The back button closes the top sheet and never leaves the site while a
  sheet is open.
- Every new string in Hungarian and English. Inputs at 16 px or more.

## Approaches

1. **Automatic re-route on the phone** *(chosen)*. The router is fast enough (about 12 ms) to run
   on every off-route trigger, and works offline. No tap needed with gloves on.
2. **A "Re-route" button in the bar.** Simpler and never surprises the skier, but it needs a tap
   at exactly the moment hands are busy. Rejected: the owner agreed automatic costs nothing extra.
3. **Server-side navigation.** Rejected: needs signal on the mountain, and the router is already
   on the phone.

## Decided

- Go, the follow bar's two lines, tap-to-expand, ✕ and back to stop.
- Re-route on 40 m / 15 s, ignoring fixes worse than 50 m, keeping destination, mode and
  no-lifts.
- Arrival at 30 m.
- One position source while following, shared with the locate dot so the two never disagree.
- When following starts, the map follows the dot (GeolocateControl's follow). A pan by the skier
  stops the camera follow, but not route following. Tapping locate brings the camera back.

### Settled after the builder check *(my calls, for the owner to check)*

**Where following lives**
- Following is app state in SkiMap, next to the sheet model. `Sheets` gains `follow: boolean`;
  following needs a route.
- Go sets From to My location and routes from the dot. A route planned from a tapped point
  becomes a route from where the skier is.
- Re-routes update the route sheet's own result, so the bar and the expanded sheet always show
  the same route.
- While following, opening the sheet does not ask for a new position: the follow watcher is the
  source.

**Sheets and the back button**
- The bar shows only when no sheet is on top. Expanding the bar opens the route sheet as the top
  sheet, and the bar hides behind it.
- Any other sheet (segment, pin, info, offline, group, links) opens over the bar without
  stopping following. Dropping a pin covers the route instead of ending it while following.
- The route sheet's ✕ while following collapses back to the bar. Stop is the bar's own ✕.
- Back closes the top sheet first. With nothing on top, back stops following; the route stays
  planned and drawn, and the route sheet opens on it.

**Position**
- The source is the locate control's own watch: follow subscribes to its `geolocate` events.
  There is no second watch. Go turns the dot on (camera follow) if it is off.
- If location is denied, Go shows the existing locate error and does not start.
- The live group's separate watch is untouched here; project 2 may share it.
- Off-route time is judged on a clock, using the last fix. With no fix for 30 s, the bar says
  "waiting for position" and does not re-route.

**What the bar shows**
- Distance left is measured along the step's `coords`; the router API does not change.
- Time left is the remaining steps' time plus the unfinished share of the current step.
- Progress and off-route distance are measured against the current step and the next two, not
  the whole route. This keeps a lift over a run, or a route crossing itself, from snapping to
  the wrong pass.
- Walk steps read "Walk to ‹next step's name›". On the last step, line 2 reads "then: arrive".

**Lifts**
- Waiting at a lift base, or riding the planned lift, is on the route.
- Riding a lift that is not on the route triggers a re-route after the 15 s. The skier changed
  plans.

**Arrival**
- Arrival needs both: within 30 m in a straight line, and progress on the last step (so a
  switchback past the end doesn't count).
- After "Arrived", following ends, the route stays drawn, and the route sheet opens.

**Camera**
- While following, the map's bottom padding equals the bar's height, so the dot sits above it.
- The route's fit-to-bounds is skipped on re-routes while following.

**Tests**
- The e2e drives the off-route timer with a fake clock instead of waiting 15 s for real.
- "Battery no worse than the dot" is a rule:
  - no extra position watch;
  - per-fix updates touch only the bar, not the whole sheet tree.

## Left to the builder

- How progress is measured along the route: projecting the dot onto the route line and taking
  the furthest point reached, or similar.
- The smoothing that keeps the current step from flickering at junctions.
- Whether the bar is a new component or a collapsed state of RouteSheet. It must respect the
  sheet model either way.
- Asking the phone to keep the screen awake while following (Wake Lock), if supported; quietly
  skipped if not.
- Test fixtures, and how the e2e smoke fakes a moving position (Playwright's geolocation
  override, stepped along a route).
