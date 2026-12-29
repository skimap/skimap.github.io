# Lift waits, hut visits and waiting for others: design

**Why.** A ski day's recording also knows how the rest of the day went. The person who skied it wants to see how long they stood in lift queues, sat in huts and waited for the others.

**What the owner approved**

- The card of an own ski day tells the total wait for lifts with the longest one, each hut with the length of the visit, and the time spent waiting for others. What is unclear is "Other stops".
- A stop from 15 minutes on counts up to 150 m from a hut. A shorter one can be a hut visit too: just the toilet.
- Days added earlier have it as well. Only the person sees their own; the privacy notice says so.
- Rules, not the model: experiments/stays/README.md has the comparison.

**Approaches**

1. *The day server works it out when the person opens the day, and keeps the answer* (chosen). It has the whole recording with its times; the cleaned runs the app gets do not hold the stops. Older days need no job of their own, and nothing is worked out about days nobody opens.
2. At upload, and older days by a timer. The same result with more parts, and an upload would take longer.
3. In the app. It would have to fetch the whole recording and a list of all huts.

**Details**

- `day/stops.py` holds the rules and their numbers. In short: a stop is a minute within 35 m. A long one by a hut, or 4 to 15 minutes by a hut, bar or toilet nearer than any lift station, is a hut visit. At a lift station with the ride right after it, it is a lift wait, also a long one when the nearest hut is over 50 m away and farther than the lift. When hut and lift are within 50 m of the stop, a queue of 10 minutes or more still counts as a hut: place and time do not tell them apart. Up to 10 minutes on a slope or at a lift it is waiting for others.
- Not counted: what comes before the first or after the last lift by more than 5 minutes (the way there and home), and anything over 5 hours (a night).
- `GET /day/uploads/<id>/stops` answers `{"stops": [{"kind", "s", "name"?}]}` in the order of the day, without places or clock times; `null` when the recording is gone. Only for the account of the day: not for owners or editors. Kept in `uploads.stops` with the version of the rules; a new version is worked out again. Re-cleaning a day does not touch it: it comes from the original.
- The server gets only `live/` and `day/`, so `python -m tools.huts` writes its list to `day/huts.tsv.gz` too. A test compares the two.
- Card: one line under the four numbers, which opens to the list. So the map stays visible at 375 px. Its place is kept while the answer is on its way. No line: no stops, an older day server, or offline.
- The day's picture and the day's part of the public map never hold stops.

**Not in it:** stops on the map, correcting a stop by hand, sums over a season.
