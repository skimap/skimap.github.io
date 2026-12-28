# Several routes, stops and places to avoid

The owner, 28 December: "The route planning should also show multiple options, have middle stops and stay away points as well", and to the plan: "Yes build it like this but put more into ensuring it is good to look at. Also don't forget the sun and such so."

## Why

The planner gives one answer. Two ways of the same length can be very different (from Tirol-Runde to Hinterglemm two ways take 24 minutes, one all black at the end), and a day has a hut in the middle and a slope that is icy or crowded.

**Goals:** choose between ways by looking at them; go through places in between; keep off a place. All of it with what the planner already knows: the colour limit, no lifts, sunny slopes, the person's own speed, the closing time, following, sharing, offline.

**Non-goals:** the best order of the stops; time spent at a stop; avoided places kept for the next route; a new server or map build.

**A failure even if it works:** ways that hardly differ; a phone screen with no map left; a chosen way that turns into another one after "Start"; a grey box of numbers nobody wants to look at.

## Approaches

- **Other ways.** (A) **Plan again with the used stretches counting 1.4 times, and keep what is really different: chosen.** Measured on 145 trips in three areas: 66 % have a second way, 25 % a third, typically 3 minutes longer. (B) The k shortest paths: they differ by a junction, not by a slope. (C) One way for each wish (fastest, easiest, fewest lifts): often the same way three times.
- **Avoided places.** (A) **The stretches within 50 m of the point are closed: chosen.** (B) A circle one can size: more to learn, and a lift overhead would close too.
- **Stops.** (A) **One plan per leg, put together: chosen.** (B) A search over places and stops at once: the same answer for a fixed order.

## What it does

**Ways.** Up to three. Another way is kept when at least 30 % of its time and 2 minutes are on stretches that no kept way uses, it takes at most 40 % or 5 minutes longer (whichever is more) and never more than 20 minutes longer, has at most 2 minutes more walking, and rides down no more gondolas. One with at least a minute less on foot than all the kept ones needs no other difference and may take 20 minutes longer. Six tries at most, each in a turn of its own, so the first way shows as fast as before and the screen never waits.

**With sunny slopes on,** the sunny way is first and the faster one it is compared with is the second, when it is different enough. Without the switch the ways are not chosen by the sun, but every way still says how much of it is in the sun, where that is known and the sky is not covered.

**The box of a way:** the minutes and the lifts, a strip of its steps in their colours (as long as they take), the steepest part, the minutes on foot (from one on) and the share in the sun. A lift that will have closed turns the lifts red. The chosen box has a blue ring. On the map the others are grey lines with their minutes; a tap on the line or the minutes chooses it.

**Stops** (up to five) have white marks with a blue number, and stand between the steps with the time of arrival. A leg starts where the one before it ended; when that is not the same place, the walk is counted.

**Avoided places** (up to five) have a red "no entry" mark, and the closed stretch is drawn red and dashed. Three kinds: `slope` (every slope within 50 m), `lift` (that lift), `run` (the whole slope, when it was chosen by its name). A tap that is not on a card decides by what is nearest. Somebody who stands on a closed stretch may ski it to its end.

**Adding them:** two buttons under From and To; with something in the list they show how many there are and open it. While a route is planned, the cards of slopes and huts and the dropped pin have "Stop here" and "Avoid" as well. Lifts have no card, so they are found by name or by a tap after "Avoid". The list changes the order and removes.

**No way:** the app says whether the avoided places are the reason, or which stop cannot be reached, with a button that removes them.

**Following:** the chosen way stays the chosen one after Start: planning again prefers its stretches, unless that costs more than an other way may. A stop is behind once its place on the way is reached (within 30 m); the bar names the next one. Leaving the way plans again through the stops that are left.

**Links:** `via=lat,lon;…` and `avoid=lat,lon,s|l|r;…`. A link without them works as before, a broken part is left out. Whoever opens it sees the first way chosen.
