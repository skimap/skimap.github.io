# Smooth small things: switches, choices, buttons, lists, messages

Third of five steps to smooth motion (cards, route planner, small things, map, laptop). Approved by the owner on 2026-12-29
with the clickable mockup and the "Between" values: small things settle in .35 s with a bounce of 36 % and a button gives
4 %; lists and messages settle in .42 s with 32 %; fades take .35 s.

## What moves
- **Switches**: the knob slides, and is a little wider under the finger.
- **Choices** (segments, the route's modes, the boxes of the ways): one mark slides from the last choice to the new one.
- **Buttons** give a little under the finger and spring back. Rows light up at once and fade when let go.
- **Lists** unfold and fold, and what is below goes along; the arrow turns.
- **Messages** under the search field drop in from the top and leave the same way. A message comes over the line that is
  there and uncovers it again; one line changes into another in place.
- **Weather**: while it loads, its place is there in the shape of the weather. If there is none, the place folds away.
  The report of open lifts, which comes later than the card, unfolds instead of pushing the rest down.

## How
- `ui/spring.ts` gets its settle time as a value; `SMALL` and `POP` stand beside the cards' feel.
- What CSS can do alone (knob, buttons, arrow) uses the same spring as a `linear()` curve in `index.css`. A test works the
  curve out of `spring.ts` and compares, so that the two cannot drift apart. Browsers without `linear()` get a plain curve.
- `ui/useMark.ts` measures the old and the new choice and plays the way between them on the mark. Only `transform`.
- `ui/Fold.tsx` plays a list's height. This is the one motion that lays the page out on the way: everything below has to
  go along, so nothing can fall apart. A list taller than the screen moves only as far as the screen shows.
- `components/lineMotion.ts` does the messages as `ui/pieces.ts` does the search row: the state changes at once, what
  leaves is a picture without a use.
- Less motion asked for on the phone: everything is in place at once.

## Not included
The minutes that roll over (with the map's step), the laptop's panels and windows, Studio's own controls.

## Ways considered
- A motion library: about 30 kB more to load, and stepped in JavaScript, which stutters while the map draws.
- Unfolding with `transform` only: needs an opaque ground under everything below a list and a second box for the rounded
  tile. Not worth it for a motion that never runs together with the map.
