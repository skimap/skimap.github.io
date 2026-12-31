# Correcting a wrong stop of a ski day: design

**Why.** The rules in `day/stops.py` guess what a stop was from its place and length. Within 50 m of a hut a long queue still reads as a hut visit, and a rest alone as waiting for others. The person who was there knows better.

**What the owner approved**

- Opening "Stops" lists every stop in the order of the day with its time ("11:42, Lift wait, 6 min") in place of one row per kind. The summary line above it stays.
- Tapping a stop marks its place on the map above the card and offers five choices: lift wait, hut, toilets, waiting for others, other. One more tap saves it, and the totals change at once.
- A stop changed to a hut takes the name of the hut within 150 m, if there is one.
- A corrected stop says "corrected"; "Back to the estimate" takes the correction off.
- Corrections outlive a change of the rules, and are deleted with the day.
- Only the account of the day sees or corrects its stops. Nothing of it reaches the public map or the shared picture. The privacy page names the time, the place and the corrections.

**Not in it:** changing a stop's length, adding or removing a stop, training on corrections.

**Approaches**

1. *A correction is kept beside the estimate, by the start and end of the stop* (chosen). A new version of the rules works the estimate out again, and the correction goes to the stop it covers for at least half of its length. The estimate stays known, so it can be taken back to.
2. Writing the new kind into the kept estimate. One field less, but the next change of the rules would lose it.
3. Keeping corrections in the app. They would be on one phone only.

**Details**

- `timed_stops` also gives the middle of the stop. `stops_of` answers `{"kind", "s", "at", "p", "name"?}`: `at` the start in seconds since 1970, `p` `[lat, lon]` with 5 decimals, `name` the nearest hut within 150 m, whatever the kind (an older app reads it for huts only). `VERSION` 3, so older days are worked out again when opened.
- `uploads.stop_fixes`: JSON `[[start, end, kind], …]`.
- `POST /day/uploads/<id>/stops` `{"at", "kind"}` answers `{"stops"}` as the GET does; `kind` null or the estimate's own takes the correction off. A corrected stop has `was`, the estimate's kind. 404 when no stop starts then or the recording is gone.
- The clock is the ski area's: the country of the nearest area in the map's list, else Central European time.
- The mark is an HTML marker. The picture of the day is made from the map's canvas, so the mark cannot be in it. A place behind the card or off the screen is brought into the free part of the map.
- The app shows the choice at once and takes it back with a message when the server does not answer.
- Servers first. An older app ignores the new fields; with an older server the app lists the stops without times and offers no choices.
