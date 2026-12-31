# Split up and meet again

A group stands at the top of a lift. Some want the easier way down, some the harder one, and they want to meet at the bottom of a lift that both lead to. The app finds such a place, sends it to the group, guides each person on the way they pick, and says when the others are expected.

**Why:** today a group can agree on a meeting point ("Where shall we meet?"), but everybody gets the same kind of way there, and nobody sees who took which one.

**What the owner said:** yes to the plan and the clickable mockup. Their worry: with the app closed a phone sends nothing, so most groups would hear from each other at the top and then no more. The feature has to be useful with the phones in the pockets.

## Goals

- A button in Friends while sharing. The app offers a place with two ways: an easier one (up to blue, or up to red) and a harder one, with the time of each and who waits how long. "Other place" shows the next one.
- When the harder way would wait long: one more lift ride first, as a switch.
- The others get it as a card and pick a way on their own phone, which then guides them.
- **It works with the phones away.** What was agreed (the place, who takes which way, when each is expected, as a time of day) stays on the server for as long as the meeting point, stays on every phone without a network and through a reload, and is brought up to date whenever somebody opens the app.
- Nothing pretends to be live. Expected arrivals are times ("≈14:22"), not a countdown, and the card names whose news is old and how old.
- Closed lifts and slopes are left out, and ungroomed ski routes too.

## Not included

- Positions from a closed app: a web app cannot send them.
- Notifications when somebody arrives: the owner said no, the news stays in the app.
- Leaving ungroomed ski routes out of the ordinary route planner.
- More than two ways; a place in the middle of a slope or at a hut.

## Approaches

1. **The meeting point carries the harder way as a few points on it, and each phone plans its own ways (chosen).** The easier way is the planner's "up to blue/red" to the place; the harder way is "fastest" through the points. Each phone starts from where it stands, at its own person's speed, and re-plans when they leave the way. The server holds very little.
2. The sender's phone sends both lines. The map of every phone would show the same, but a line cannot be re-planned after a wrong turn and does not fit the server's 1 KB limit.
3. The server finds the place. It would need the route files and the search in Python as well: a second copy of the planner to keep the same.

For the phones that are away: keeping the last news on the server and on each phone (chosen) against sending it once at the split and never again (simpler, but opening the app at the lift would then tell the others nothing).

## How it works

**The place** (`live/split.ts`). From the asker's place, over groomed and open slopes and walks up to a minute, no lift: the bottoms of named lifts that the easier way reaches in 2 to 30 minutes. For each, harder ways that have at least 300 m of slope above the limit of their own, 75 m or more from the easier way, and share at most half of their time with it. The easier group counts 20% slower than usual and the harder one 20% faster: the friends' own speeds are not known. The places come in the order of the time one group waits. Each is then planned with the real planner, as the phones will, and kept only if that gives the same two kinds of way.

**The points.** One, two or three points on the harder way's own stretches: the fewest with which the planner takes that way. They are not stops: the guidance does not speak of them.

**One more lap.** Offered when the harder group would wait more than 3 minutes, the lifts still run, and a lift ride first brings the difference down to 3 minutes or less. It is two more points: the bottom and the top of that lift.

**The server** (`live/server.py`). A meeting point can carry `split: {via: [[lat, lon], ...]}` with 1 to 5 points and gets an id from the server; `mode` is the easier way's limit. A position update can carry `pick: {split: id, way: "easy" | "hard"}`; one for another id counts as none. A member with a way has `way`, `due` (seconds until the expected arrival, negative once past) and `there`. An update without an ETA keeps the last one. A member with a way is kept as long as the meeting point is, but the position still goes after 10 minutes. The answer says `split: true`, so that the app shows the button only with a server that knows it.

**The phone** (`live/session.ts`). It sends the pick with every update, the first time with the time it planned for that way. It keeps the split, the picks and the expected arrivals in its own storage. When the app is opened again it sends its news at once, and again with the first new position.

**The map build.** A route edge along a ski route that OpenSkiMap calls ungroomed (`grooming` "backcountry", or `difficulty` "freeride" or "extreme") gets a 1 at the end. Older apps do not read it. On a map built before, nothing is marked and nothing is left out.

**On the screen.** Phones first, 375 px. The split sheet and the pick sheet leave the map visible with both ways on it in the slopes' colours. While skiing a small card above the guidance bar shows both groups; without guidance it lies above the bottom bar. In the Friends window it takes the place of the meeting point's card. An app from before sees an ordinary meeting point with the easier limit.

## Edge cases

- No such place from here: the app says so, and offers the other limit, then "Where shall we meet?".
- Somebody stops the guidance: their choice and last expected time stay.
- Another meeting point is set, or it is ended: every choice goes with it.
- Somebody does not pick: the card names them.
- The server restarts: the group forms again with the next updates, the meeting point is lost, as today.
- The expected time has passed and there is no news: the time stays, with how old the news is.
