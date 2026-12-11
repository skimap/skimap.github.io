# UI polish (Project 2, part A)

Four fixes the owner asked for on 2026-12-09, done before the group layer (part B, designed separately).

## What the owner reported

1. **Pinching the UI zooms the whole page.** On a phone, a pinch that starts on the search bar,
   the buttons or a sheet zooms the page instead of the map. Only the map may zoom.
2. **The map credits look ugly.** On a phone the credits open expanded at load. They wrap over
   two lines and sit under the Steepness/Heat map switcher, which hides half of the text.
3. **On a PC the route planner's locate button and ✕ don't line up.** The ✕ in the header and the
   locate button beside From are different sizes and sit on different centre lines.
4. **The top fade looks weird in the installed app.** On iPhone the status bar shows a white band
   fading into the map.

## Approaches

- **Pinch.** (a) A viewport with `maximum-scale=1, user-scalable=no`, plus `touch-action` CSS, plus
  iOS `gesturestart`/`gesturechange` preventDefault outside the map *(chosen)*. iOS Safari
  ignores `user-scalable=no` on its own, so the gesture events are what actually stop it there.
  (b) Only `touch-action`: not honoured for pinch on older iOS. Rejected.
- **Credits.** (a) Start collapsed to the ⓘ button. When opened, show a tidy card above
  everything *(chosen)*. (b) Move the credits into the About sheet only: OpenStreetMap asks for
  attribution on the map itself. Rejected.
- **Top fade.** (a) Draw the app under the status bar: `viewport-fit=cover` and
  `apple-mobile-web-app-status-bar-style: black-translucent`. The map then shows behind the clock,
  and the top bar moves down by the safe-area inset *(chosen)*. (b) A solid status bar in the
  brand colour: it wastes space and still looks bolted on. Rejected.
  *Superseded 2026-12-11:* on iOS 26+ `black-translucent` makes the system keep a frosted blur over the
  status bar whatever the page does. The tag is gone; an invisible, full-width fixed strip in the surface
  colour (`.status-strip` in `index.html`/`index.css`) gives WebKit the colour to fill the bar with instead,
  so the bar is a solid band and the map starts below it. Existing Home Screen icons keep the old style
  until removed and added again.

## Design

1. **Only the map zooms.**
   - Viewport: `width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover`.
   - `html, body`: `touch-action: pan-x pan-y`, so there is no page pinch and no double-tap zoom.
     Scrollable sheets keep vertical scrolling.
   - `gesturestart`/`gesturechange`/`gestureend` are prevented on the document (iOS).
     MapLibre uses touch events, so map pinch keeps working.
   - Map pinch, rotate and double-tap zoom behave exactly as today.
2. **Credits.**
   - Compact attribution starts collapsed to the ⓘ, on phones and PCs alike. Tapping ⓘ opens it.
   - When open, it is a white rounded card:
     - 12 px text;
     - inside the screen margins, wrapping cleanly;
     - drawn above the legend and switcher;
     - bottom-right.
   - Tapping ⓘ again closes it. Map interaction also closes it.
   - The follow bar lift from the follow project still applies.
3. **Route planner alignment (PC and phone).**
   - The header ✕ and the locate button beside From are the same size (44 × 44).
   - Their centres sit in one right-hand column.
   - The To field ends at the same right edge as From. The empty space under the locate button is
     kept, so both fields are the same width.
4. **Status bar.**
   - In the installed app the map runs under the status bar.
   - The search bar and button row start below `env(safe-area-inset-top)`.
   - In a normal Safari tab nothing changes visually.
   - Any top sheet, panel or chip positioned from the top also respects the inset.

## Left to the builder

- Exact CSS for the attribution card.
- Whether the `gesture*` listener lives in main.tsx or a tiny module with a test.

## Checks

Phones first (375–390 px):
- A Playwright smoke check: a pinch on the top bar does not change `visualViewport.scale`; a map pinch zooms the map.
- The attribution starts collapsed.
- The ✕ and locate centres are within 1 px horizontally.
- Screenshots at 390 px and 1280 px.
