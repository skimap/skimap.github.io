# Leave by: when to start for home

**Asked for:** "Leave here by 15:20 to get home", from the last lifts and the person's own speed.

A wrong time can leave somebody on the wrong side of a mountain. So there is one careful time only, never "the last possible" one, and what is not known is said.

## Rules

- **Home** is a place that the person marks once: a hotel, a car park, a lift, a hut. It stays on the phone (`skimap.home`), and is not sent or shared.
- **The time** is worked out backwards from home over the route network. Per lift 5 minutes of queue, and 10 minutes to spare before its last ride. Skiing and walking count 25% longer, 50% while the person's own speed is not known. The day on the slopes ends at 17:30. Rounded down to 5 minutes.
- **The last ride** of a lift: from the resort's list where it holds today (status/status.ts, `hours`), else what the person typed today from the board at the lift, else 15:30. With a guess among them the time has "≈" and the sheet says "Estimate". A closing time before noon is a hole in the data and counts as not known.
- What today's report calls closed is left out, as in the route planner, with the same corrections. Where the only way home goes over it, the sheet says so and has "It is open".
- **A lift that runs must have a way down.** Where every way from its top is reported closed, the reports contradict each other: the map has the border between two slopes elsewhere than the resort (Piancavallo: the lower half of 10 is their 11), or the report is late. Then the way with the fewest closed metres counts for the way home, and only where there is no other. The time gets "≈", and the sheet names the closed slopes and the lift. On 2027-01-01 this was so for 67 of 4,481 running lifts. The lengths that resorts give could not move the border itself: only half are within 25% of the map's.
- **States:** no lift on the way (no time at all: the slopes are open longer), fine, soon (30 minutes before, orange), now (the time is past: red), late (red: not even with nothing to spare). The way down without a lift shows when it is late, and when there is no way home. Between 21:00 and 06:00 nothing is late: people plan the next day.
- **On the map:** a button of its own under the location button, below the compass. The line of the resort, offline and the friends stays as it is. The button shows only within 40 km of home, so last year's hotel is gone by itself.
- **On cards** of a lift, slope, hut or pin: "From here: leave by 15:20", and on those of a lift, hut or pin "I am staying here". For a lift both mean its bottom station, as "Route here" does.
- The position is asked for by a tap only. Once the browser allows it, it is read again every minute while the app is looked at.
- No warning with the app closed: a web app cannot follow a phone in a pocket.

## Parts

- `route/home.ts`: the search backwards (one run gives the time for every place, about 10 ms), the way home with its lifts, the lowest place without lifts. Pure, tested.
- `status/lastRides.ts`: line of the map -> last ride today.
- `home/store.ts`: home and the typed time on the phone. `home/useLeave.ts`: the network, the reports, the position and the clock together.
- `components/HomeButton.tsx`, `HomeSheet.tsx`, `HomeRow.tsx` (on the cards), `useHomeMarker.ts`.
- "Start" hands the way to the route planner, which keeps to it: its own quickest way could go over a lift that closes sooner.

## Approaches

- **Own button (Bence's choice, 2026-12-30)** or the line under the search. That line says one thing at a time, so it would hide the resort or be hidden by the friends.
- **Search backwards (chosen)** or plan the way for many departure times and look which still works. Backwards gives every place at once, so the cards and a moving skier cost nothing more.
- **15:30 for a lift that is not known (chosen)** or no time at all there. Hours are known for 360 of 8,032 lifts, so without a guess most areas would have nothing. 15:30 is the earliest last ride among the known ones.

## Not included

A notification, the way home of friends, the last bus, a limit on steepness (a black slope on the way is said).
