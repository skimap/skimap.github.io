# Smooth laptop: panels and windows

Last of five steps to smooth motion. Approved by the owner on 2026-12-29 with the clickable mockup and the "Between"
values: windows .42 s, 32 % bounce on the way in; calm on the way out.

## What moves (from 640 px)
- **Side panels** (route, friends, reports) slide in from their edge and out to it. The map key, the status line and the
  toolbar go along with the edge that pushes them; the search leaves upwards and comes back.
- **Small window** (friends) grows out of its button and shrinks back into it.
- **Big window** (account, ski day) rises over the dimming map. Its tab mark slides, a new tab's content comes up a little.
- **Map key**: grows and shrinks to the key of the chosen view, or closed, while one content fades into the other.
- **Bar of the small route**: rises and sinks instead of jumping.

## How
- `ui/windows.ts`: as with sheets, a closed window is gone for the app at once and its picture leaves. Opened again on
  its way out, it turns round where it is. A window's own markup is a component that is there only while it is open.
- `components/useGlide.ts`: on a laptop it goes sideways, for what names its side.
- `ui/Growing.tsx`: the one place, beside an unfolding list, that lays out on the way.
- Less motion asked for on the computer: everything is in place at once.

## Not included
Floating cards (menu, a slope) keep their short rise, which was there before. Dragging or resizing windows.
