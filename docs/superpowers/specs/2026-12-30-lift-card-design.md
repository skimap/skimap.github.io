# A card for a tapped lift: design

Approved by the owner on 30 December 2026, as a bullet list.

**Why.** Closed lifts are drawn faint since the live status came, but a lift had no card: a tap on it did nothing, or opened a recorded track that happened to pass there. So nobody could learn why it is faint. The card of a closed slope already says "Closed, as of 13:40".

**What the owner approved**

- A tap on a lift's line or name opens a small card with its name, for every lift drawn on the map.
- A faint lift's card says "Closed" or "Being prepared" with the time of the report, and that this is why it is faint.
- Other lifts: "Open" with the time, or "We have no report on this lift". An older report says which day it is from.
- The type of the lift, and today's hours, where they are known (hours: only around South Tyrol).
- "It is open" as on slopes: the lift is not faint any more, and the route planner uses it for the rest of the day.
- "Route here", and "Stop" and "Avoid" while a route is planned.
- The lift is drawn at full strength while its card is open.
- Where a lift crosses a slope the tap opens the slope; a tap on the lift's name always opens the lift.
- Limits, said to the owner: LiftRadar gives no reason (wind, repair), and lifts without a name or number are no lines of their own on the map, so they have no card.

**Approaches**

1. *Ask the map's own lift lines and names, and give the lift a card of its own* (chosen). The tiles have the id and name of every lift that is drawn, and the reports are tied to the same ids. App only.
2. Put the lifts into the card of official runs (`EstimateSheet`). One card less, but nearly every number in it is about a slope.
3. Only faint lifts can be tapped. Less code, but a tap that works on some lifts only looks broken.

**Details**

- `map/lifts.ts` finds the lift: its name first, before any slope; then its line, right under the finger, unless a slope section or an official run is drawn there; last its line in the same rings around the finger as the slopes. Recorded tracks do not come before a lift that is under the finger: where days are recorded they run beside and over nearly every lift, and at the Kitzsteinhorn hardly any lift could be tapped otherwise. The line is 1 to 3 px wide, so it is asked with 7 px more: as wide as the invisible lines of the slopes. The place of the tap becomes the nearest point on the lift: at zoom 14 a finger beside it is over 100 m away, and "Avoid" looks within 50 m.
- "It is why the map draws it faint" is said only when it is: the switch is on, the view is Steepness, and the lift is in the list that the map draws faint (today's report, from 09:00 on, of a resort that is open).
- "We have no report" must not be said of a lift that a neighbouring area reports on, because the map only asks for the area it shows. So the card also asks for the areas around the lift, as the route planner does for its ends, and says nothing until they have answered.
- "Route here" and "Stop" lead to the bottom station: nobody can get to the middle of a lift, and the router would take the nearest slope instead. The route network knows the station; it is about 1 MB, so the route window finds it once it has loaded the network, not the card. Without the lift in the network the tapped place stays.
- In the sun view a lift opens where no slope is under the finger. There nothing is faint. The embedded map has no lift cards: it has no status.
- The card goes when the lifts are switched off.

**Not in it:** a reason for the closing, the lift's length and height (not in the tiles), sharing a correction with others.
