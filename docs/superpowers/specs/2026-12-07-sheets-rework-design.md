# Sheets and popups rework — short design

2026-12-07. Approved by the owner ("Write the implementation plan", after the proposal below).

## Why

Problems the owner reported, and what the audit found behind each:

- **"All popups appear on the same spot overlapping with each other."** Seven bottom sheets
  (descent, segment, route, pin, offline, group, join) each manage their own open state, so two
  can show at once. On a PC, the route planner and the segment card overlap.
- **"On phone the info popup is hidden behind the bottom UI elements."** The info popup is a
  centred modal sized at 90vh, so on phones the browser's toolbars cover its lower part.
- **"The offline, saved map is always on top even when in dropdown menu."** The resort dropdown's
  list is drawn inside the top bar's stacking context, so the offline and group chips, mounted
  later, paint over it.
- **"Sometimes going to a resort through the dropdown menu zooms in the site."** iOS zooms the
  page when an input with text under 16 px gets focus. The search box is 14 px, and so are the
  pin and name fields.
- **"Pasting a group invite is not possible inside the webapp."** The installed app has no
  address bar, so an invite, a shared pin or a shared route can only be opened as a link from
  outside the app.

## Approaches

1. **One sheet manager in SkiMap** *(chosen)*.
   - A single state holds the top sheet, plus whether a route sits underneath.
   - The sheet components stay as they are; they read open/covered from the manager.
2. **Stack the sheets visually on PC** (side by side). This leaves phones overlapping, and every
   pair of sheets needs a layout. Rejected.
3. **A router or URL per sheet.** Heavy, and it fights the existing back-button closer. Rejected.

## Design

1. **One sheet at a time.** Opening any sheet closes the others, with one exception:
   - The **route** stays underneath. While another sheet (segment, descent, pin, offline, group,
     join, info, link) covers it, its panel is hidden but the route stays drawn.
   - Closing the covering sheet brings the planner back.
   - The phone's back button closes the top sheet first, then the planner.
   - Dropping a pin still closes the route, as today.
2. **Info becomes a bottom sheet** like the others.
   - Every sheet's height is measured against the visible screen (`dvh`), not `vh`.
   - Every sheet pads its bottom by the phone's safe area.
   - The info sheet may grow to 85% of the visible height; the others keep 60%.
3. **Dropdown and inputs.**
   - The resort list renders into `document.body` above everything (z 1500).
   - Every text input is 16 px.
4. **Link sheet.**
   - The link button opens a small sheet with two parts:
     - "Share this view" (today's behaviour);
     - "Open a link": a text field, a Paste button (where the browser allows reading the
       clipboard) and an Open button.
   - It accepts any siterkep.hu link: a group invite, a shared pin, a shared route, or a view
     (`#zoom/lat/lon`).
   - An unrecognised link shows "This is not a siterkep.hu link".
   - The group sheet's start screen gets "Got an invite? Paste it" which opens the link sheet.
   - *(my call: one place for every link type rather than an invite-only field.)*

## Left to the builder

The exact layout of the link sheet within the existing sheet style, and the e2e assertions'
mechanics.
