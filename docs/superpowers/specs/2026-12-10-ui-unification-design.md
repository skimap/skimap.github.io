# One look for siterkep.hu: UI and UX unification

Date: 2026-12-10. Status: approved for build by the owner ("A, write it and develop it instantly"), without a
separate review of this document.

## Why

The app grew screen by screen across six projects. A review against Apple's Human Interface Guidelines (HIG), using
the apple-design skill, rated it "Needs work": the core (map first, piste colours on snow, 44 px controls, swipe and
Back to close sheets, the dark follow bar) is good, but the chrome around it is a patchwork. It has 23 raw colours
(six blues, three error reds), four sheet title sizes, six ways out of a sheet, button styles copy-pasted into seven
files, no press or focus states, text below contrast minimums, text that ignores the phone's text-size setting, no dark
appearance, and seven unlabelled floating buttons with chips and banners stacking under them at hard-coded offsets.

The owner wants the whole app unified in Apple's style, with dark mode, before the next feature ("add your day") is
built on top. They liked the add-your-day mockups (the artifact "Add your day mockups"), which set the look.

## Goals

- One set of design tokens (colour roles, type scale, radii, spacing) used by every component, in light and dark.
- A handful of shared parts every screen is built from: sheet, button, segmented control, switch row, stat tile,
  grouped list rows, field, icon set.
- A calmer map: three floating controls (Layers, Locate, More) and one status line, instead of seven buttons plus
  stacking chips and banners.
- One sheet anatomy and one rule for getting out of a sheet.
- Accessibility floors met: contrast (4.5:1 text, 3:1 large or bold text and UI boundaries), text that follows the
  phone's text size, press and keyboard focus states, 44 px targets.
- Dark mode for the interface, following the phone's setting.

## Non-goals

- No dark map. The map stays light in both appearances: snow white with the piste colours, which read best in
  sunlight. A dark map style is a possible later project.
- No change to what any feature does (routing, group, sun, offline, links, pins), apart from where it is opened from.
- No new feature. "Add your day" gets its own short design next and is built on these parts.
- No UI library. Owner chose approach A (below).
- No page pinch-zoom. The owner asked earlier that pinching zooms only the map; that stays (see Accessibility).

## Anti-goals (a failure even if it works)

- Breaking what works: swipe-down to close, Back closing sheets in order, the follow flow, offline loading.
- A bigger offline download for a look.
- An app that looks like an iPhone clone on Android, or like a template with no point of view.

## Approaches considered

- **A. Our own small set of shared parts (chosen).** Tokens as CSS variables that switch for dark mode, about eight
  shared parts, and every screen moved onto them one at a time with tests after each. Keeps the hard-won behaviour,
  adds nothing to download. Cost: we design the parts ourselves; the mockups and the review already did most of it.
- **B. An iOS-look component library (Konsta UI, Ionic).** iOS look out of the box, but its sheets and navigation
  would replace ours and put swipe, Back and offline behaviour at risk, add download weight, and make Android look
  like iOS. Rejected.

## Decisions the owner made

- Three floating controls, Layers, Locate and More; everything else moves into More as labelled rows.
- Dark mode for the interface, following the phone, no in-app switch.
- Pinch still zooms only the map (earlier decision, kept).
- Approach A.

## Design

### Point of view

Identity lives in three places only: the snow map with its piste colours; deep ink "live" surfaces (the follow bar);
and magenta for "your" track (used by add-your-day). Everything else is quiet: system type, one blue for actions,
one grey scale.

### Tokens

Defined once as CSS custom properties on `:root`, overridden under `@media (prefers-color-scheme: dark)`, and exposed
to Tailwind as named colours, so components never write a hex value or a Tailwind palette colour (gray-*, blue-*).
`color-scheme: light dark` is set on the root. Piste, heat, sun and lift data colours stay constants in `legend.ts`
and the map style; they are data, not chrome.

| Token | Light | Dark | Use |
|---|---|---|---|
| surface | #ffffff | #1c2331 | sheets, floating controls, menus |
| surface-2 | #eef1f6 | #2a3345 | tiles, grouped rows, secondary buttons, segmented track |
| segment-on | #ffffff | #46516a | the selected segment's pill: white on the light track, lighter than the track in dark (1.6:1 against it; ink on it 6.7:1) |
| ink | #141a26 | #e8ecf3 | primary text (17.4:1 / 13.3:1) |
| ink-2 | #4a5263 | #a7b0c0 | secondary text (7.8:1 / 7.2:1) |
| ink-3 | #6b7280 | #98a2b5 | placeholders, disabled reasons (4.8:1 / 6.1:1 on surface) |
| separator | #dfe4ec | #343e52 | hairlines between rows |
| field-border | #7d899c | #717d96 | input outlines and switch tracks (3.5:1 / 3.8:1 on surface, 3.1:1 on surface-2 in both) |
| accent | #1d73d8 | #1d73d8 | filled primary buttons, selected states (white on it 4.67:1) |
| accent-text | #0062ce | #6cb0ff | links and blue text (5.8:1 / 7.0:1) |
| accent-tint | rgba(29,115,216,.12) | rgba(29,115,216,.28) | selected row backgrounds |
| danger | #b3261e | #ff8a80 | destructive text and the destructive confirm fill (6.5:1 / 6.9:1) |
| on-accent | #ffffff | #ffffff | text and icons on accent fills (4.67:1) |
| on-danger | #ffffff | #1c2331 | text on the destructive confirm fill (6.5:1 / 6.9:1) |
| warn | #8a5a00 | #e0a030 | warnings |
| ok | #1d7a3c | #4cc27a | success |
| mine | #c2187a | #e0509e | "your" track (reserved for add-your-day) |
| live | #141a26 | #0b0f17 | follow bar background; white text 17.4:1 |
| on-live | #ffffff | #ffffff | text on live |
| on-live-2 | #c9d6ea | #c9d6ea | secondary text on live (11.9:1) |
| scrim-shadow | rgba(20,26,38,.16) | rgba(0,0,0,.5) | sheet and control shadows |

Dark-mode values marked in the review as unchecked are checked with the skill's contrast script during the build and
adjusted until they pass.

Type scale (Apple's iOS sizes at the default text size), as Tailwind font sizes `title`, `headline`, `body`,
`callout`, `subhead`, `footnote`, `caption`, `metric`, `metric-sm`:

| Style | Size / line | Weight | Use |
|---|---|---|---|
| title | 22/28 | 700 | every sheet title |
| headline | 17/22 | 600 | row titles, section heads |
| body | 17/22 | 400 | body text, buttons (600) |
| callout | 16/21 | 400 | compact body where 17 does not fit |
| subhead | 15/20 | 400 | subtitles, secondary lines |
| footnote | 13/18 | 400 / 600 | section labels (600, uppercase, +0.04em), fine print |
| caption | 12/16 | 400 | the smallest text anywhere (chart ticks) |
| metric | 28/32 | 700, tabular | stat tile numbers |
| metric-sm | 22/28 | 700, tabular | follow bar line, times |

Weights 400, 600, 700 only. Font: the system stack (`system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`).

Radii: 8 small, 12 buttons, fields, segmented track, status line, floating controls; 14 tiles and grouped rows;
20 sheet top corners; full for chips, round icon buttons and the selected segment. Spacing scale 4, 8, 12, 16, 20,
24; sheet side padding 16; 12 px between floating controls.

### Text that follows the phone's text size

Page zoom stays blocked (owner's choice). Instead, all type sizes are `calc(var(--ts) * Npx)`. `--ts` is set on the
root at start-up from a hidden probe element styled `font: -apple-system-body`: its computed size divided by 17,
clamped to 1..2. On iPhone this follows the Text Size setting (Safari maps Dynamic Type to that font); elsewhere the
probe reads the browser default and `--ts` stays 1 (Android Chrome already scales text through its own setting).
`--ts` is re-read when the page becomes visible again. Spacing does not scale; layouts must survive `--ts` = 1.5
without overlap (checked in the e2e at that value).

### Shared parts

- **Button**: variants primary (accent fill, white, one per view), secondary (surface-2, accent-text), destructive
  (surface-2, danger text; its confirm step is danger-filled), plain (no fill, accent-text: Cancel, Not now). 50 px
  tall full-width in sheets, 44 px minimum anywhere. Pressed: darker or 70% opacity. Disabled: 40% opacity and, where
  the reason is not obvious, a one-line reason below. Keyboard focus: 2 px `accent-text` outline (3:1 or better on surface and surface-2 in both appearances), 2 px offset.
- **Icon button**: 44 px circle on surface-2 (in sheets) or the floating control style (on the map).
- **Segmented control**: equal segments on a surface-2 track, the selected one a `segment-on` pill with ink text, 44 px
  tall, at most five segments. Used for the map layer, route mode and the sun day picker.
- **Switch row**: label left, switch right, 44 px row. Replaces "No lifts" as a toggle-looking button.
- **Stat tile**: surface-2, radius 14, subhead label over a metric value with an optional unit and swatch. Replaces the
  duplicate tiles in the descent and segment sheets.
- **Grouped list**: rows on surface-2 with radius 14 per group, separator lines between rows, 44 px minimum row, an
  icon slot, title, optional value or detail, optional chevron. Used by More, About, and later the report reasons.
- **Field**: text of `max(16px, calc(var(--ts) * 16px))` (iOS does not zoom it, and it follows the text size), 44 px tall, field-border outline, radius 12, focus ring as buttons.
- **Icons**: one set on a 24 px grid, 2 px stroke, round caps and joins, outline at rest and filled when active; no
  text glyphs (ⓘ ▾ × →) as icons.
- **Section label**: footnote 600 uppercase, ink-2.

### Sheet anatomy

One sheet component for everything that slides up:

- **Header**: title (title style) on the leading side. Information sheets have a round close button (icon button, X)
  on the trailing side, as Apple Maps cards do. Task sheets that commit a change (pin edit, set meeting point, join a
  group) have a plain "Cancel" on the leading side and their confirm action at the bottom, and no X. An optional
  subtitle line (subhead, ink-2) sits under the title.
- **Sizes**: a card sheet fits its content up to 60% of the screen. A resizable sheet (About, Route, Group, Offline,
  More if it overflows) opens at the medium detent (50%) and can be dragged or its grabber tapped to the large detent
  (85%). Only resizable sheets show the grabber (36×5, separator colour).
- **Body**: 16 px side padding, 12 px between groups.
- **Actions**: a pinned footer with the safe area below it: one primary, then secondary or plain.
- **Ways out, everywhere the same**: swipe down, the Back button or gesture, Escape, and the visible X or Cancel.
  Nothing else closes a sheet, and a sheet never re-opens by itself after another closes (the join card's auto-return
  goes; the join invite is reachable from the status line instead).
- **One sheet at a time**: opening a sheet replaces the one on top, as `sheets.ts` already does; the route stays
  beneath as today.
- **Look**: surface, 20 px top radius, shadow, no dimming of the map. It slides up in 300 ms on open; no animation
  with reduced motion. From 640 px wide it stays a floating card at the bottom right, 380 px wide.

### The map screen

Phone:

```
┌──────────────────────────────┐
│ [ Search resorts…          ] │  search pill, full width, surface
│ [status line        ]   [▦] │  one status line (left); Layers
│                         [◎] │  Locate
│                         [⋯] │  More (a vertical group of three)
│            map               │
│                              │
│ [piste key bar          ]    │  compact key, tap opens Layers
│ [follow bar while following] │
└──────────────────────────────┘
```

From 640 px: the search pill (300 px) and the control group sit in one row at the top right, the status line under
them, the layer panel bottom left as today.

- **Floating controls**: surface at about 92% with `backdrop-filter: blur(20px)` and a solid surface fallback (always
  solid under `prefers-reduced-transparency`), radius 12, 1 px separator between the three, light shadow, 22 px
  icons, 44 px each. Each has an accessible name and, being a group of three in a fixed place, needs no visible label.
- **Layers** opens the Layers sheet: a segmented control for the layer (Steepness, Heat, Sun, as available) and the
  key for the chosen layer. It replaces the legend's own sheet; the bottom key bar stays as the always-visible key and
  opens the same sheet when tapped.
- **Locate** is the existing locate control, restyled.
- **More** opens the More sheet, a grouped list with icon, label and, where useful, a value:
  - Route (when the build has routes)
  - Group (when the live server is set; value "Sharing" while sharing)
  - Offline maps (value: saved size or "Not saved")
  - Share or open a link
  - Language (value: Magyar or English; tapping switches; the app starts in the phone's language when it is Hungarian
    or English, as today)
  - About siterkep.hu
  "Add your day" will become the first row in the next project.
- **Status line**: one strip under the search pill showing the single most important of: the meeting point banner (with
  its "Route there" and dismiss actions), a pending group invite ("Join …"), group sharing status, offline status. It
  is a normal flex child of the top area, so nothing is positioned by hard-coded pixel offsets. A toast (for example
  "Link copied") appears in the same place briefly, then the strip returns. Sheets cover it.
- **Follow bar**: stays the one dark live surface (live tokens, metric-sm), unchanged in behaviour; it gains a pressed
  state.
- **Map attribution**: restyled to surface and ink tokens; stays visible.

### Copy

Verb-first button labels; one name per action through a flow; sentence case in both languages (the app's existing
convention in English and Hungarian), applied everywhere. Errors say what happened and what to do. The About title
becomes "About siterkep.hu". New strings are added in both languages in `i18n.tsx`.

### Accessibility

- Contrast as in the token table; the About sheet's grey footer and blue links are fixed (links get accent-text and an
  underline).
- Every icon-only control has an accessible name; touch targets 44 px with 12 px between floating controls; chips that
  look 32 px have a 44 px hit area.
- Press and focus-visible states on every interactive element.
- Reduced motion: no slide or fade. Reduced transparency: solid surfaces.
- Text size as described above; the e2e checks a 390 px screen at `--ts` 1.5 for overlap of the top area and sheets.

### Checks that keep it unified

- A unit test scans `src/components` and `src/ui` (tests excluded) and fails on a raw hex colour, an rgb()/rgba()
  literal, or a Tailwind palette colour class (gray-, blue-, red-, …, white/black text or background), with an
  allowlist for data-colour files (`legend.ts`, `map/style.ts`, sun colour constants). During the build the scan
  covers a growing list of migrated files; at the end it covers everything.
- The e2e smoke test opens features through More, and runs once in dark appearance (`colorScheme: 'dark'`) and checks
  that sheets use the dark surface while the map canvas is unchanged.

## What is left to the builder

Exact component and file names beyond those above; icon artwork within the stated rules; detent drag physics (reuse
the existing release logic in `ui/sheetDrag.ts`); how each existing sheet's content maps onto grouped rows and tiles,
following the anatomy; Hungarian wording of new strings; adjusting dark values that fail the contrast script.

## Calls made without the owner (theirs to overturn)

- Trailing X on information sheets (Apple Maps card pattern) and leading Cancel only on task sheets, rather than a
  leading Close everywhere.
- The map stays light in dark mode.
- Text scaling through a `--ts` multiplier read from `-apple-system-body`, since page zoom stays blocked.
- The join card no longer returns by itself; a pending invite shows in the status line.
- Sentence case kept (not Apple's title case for buttons), because both languages already use it and Hungarian does
  not use title case.
- Medium/large detents only on About, Route, Group, Offline and an overflowing More; other sheets are cards.
