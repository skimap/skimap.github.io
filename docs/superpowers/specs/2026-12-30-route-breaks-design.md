# A break at a stop of a route

The owner, 30 December, to the plan as a list: "Yes".

## Why

A stop takes no time: the planner skis on in the moment it arrives. With a lunch on the way every later time is too early, the arrival included, and nothing says that the lift home will have closed by then.

**Goals:** a break at a stop, counted in everything that comes after it. **Non-goals:** a warning that the hut is closed then (hours are known of one place in five), breaks the app adds by itself, the best order of stops, a break at the destination.

**A failure even if it works:** a hut beside the slope that makes the app plan a new way in the middle of lunch; ways that count as "not much longer" only because of the lunch.

## Approaches

- **Where the break counts.** (A) **In the way itself, chosen:** `total`, the later `startOffset`s and the sun of the later legs contain it, so the closing check, the arrival and the shared arrival are right without knowing of breaks. (B) Added where a time is shown: a dozen places, and each new one can forget it.
- **The break while following.** (A) **Reaching the stop plans the rest of the way from there, to leave when the break ends, chosen:** the stop is behind, the times in the sheet are right, and the bar needs only the end of the break. (B) Keep the old way and remember which stops have been rested at: every new plan in between (a status report, a changed option) has to be told again.
- **Setting it.** (A) **Buttons for 15, 30, 45, 60 and 90 minutes, chosen:** one tap with gloves on. (B) A time field: exact, and slow on a phone.

## What it does

**The list of stops.** Under the name of a stop: "+ Break", or "45 min break". It opens six buttons in the row's own place: no break, 15, 30, 45, 60, 90 min. A choice closes them. A new stop has no break. A break moves with its stop.

**Times.** The stop shows "12:13–12:58", in the list and between the steps. The headline is the whole time with the break, from an hour on as "1 h 9 min", and a line under it says "45 min of it break". The boxes of the ways and the minutes on the map are the time on the move, as their strip is: that is what the ways are compared by.

**Choosing ways.** "Not much longer" is measured without the breaks. A changed break keeps the chosen way and does not move the map. A lift boarded after closing is red as before; the break is never shortened.

**Following.** A stop with a break is reached within 30 m on the way, as before. The break then runs: the bar says until when, how many minutes are left and what comes next. During it nobody is "off the route". It ends at its time, or when the skier has been more than 150 m from where it began for 15 seconds; then the way is planned from there, to leave now. Without a position (inside a hut) the clock runs on. The time left, which the group sees, contains the rest of this break and the ones ahead. If a gap in the position jumps past a stop, there is no break there.

**Links:** `break=45;0;30`, minutes in the order of `via`, left out without breaks. An unknown number is no break. The old app ignores it, old links work as before.
