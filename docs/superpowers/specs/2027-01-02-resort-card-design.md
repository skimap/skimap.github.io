# The card of a ski area, with signs: design

**Why.** The lists of lifts and slopes made the card up to 19,700 px long at 375 px (Saalbach), with a section about recordings and a list of runs under it. The owner chose *signs* from the mockups, with these changes: a sign also says whether we have a recording, the section about recordings goes, lifts get signs too, and both tiles are closed until tapped, so that the bottom is near.

**What it shows, from the top**

1. The weather of five days. The owner found "noon temperature and fresh snow at 2,404 m" in one line under the numbers unclear. So the height stands in the title, and each row of numbers has its own name over it: the temperature at noon, and the new snow since the afternoon before (from 16:00 to 16:00, as the lifts close then).
2. Two tiles, "Lifts" and "Slopes": how many are open, a bar, and one small line with the names where at most five are closed (or open). A tap unfolds the signs. A resort that is closed altogether says so above them.
3. The signs, one kind of lift or one colour of slope at a time, in seven columns. Lifts are square, slopes round; a name without a number is a pill. Full of colour: recorded. Pale with a dashed edge, as on the map: nobody has recorded it. Pale with a whole edge: our map has no slope that fits. Grey and struck through: closed. A triangle: steeper than marked. A key below names only the looks that are there.
4. A tapped sign says under its row what is known of it, and "Show on the map" leads to its card (a slope without a recording has none: the map flies there and the page closes). Back finds the tile as it was left; closing the page closes the tiles.
5. When it was reported and by whom, the resort's own page, the picture of the slopes without recordings, and the code for other sites.

**Which report is which of our runs.** First by the number on the sign, or the whole name where it has none. Where the number is there twice or nothing is called so, by the lines of the map: the map build adds to the status file of each recorded area what `resorts.json` calls each reported slope (`runs`), and for every area where each lift begins (`spots`). A slope that stays unclear is shown as "not on our map", never as recorded or missing.

**Areas nobody has recorded** have the same tiles with the estimated numbers, every slope with a dashed edge, and the note about estimates.

**Left out on purpose.** The counts of recordings, of slopes steeper than marked, and the list of missing slopes: the signs say it one by one.

**Not chosen**

- The ids of every run in `resorts.json`: that file is loaded at the start of the app, and would grow from 60 to 96 KB. The status files are loaded only with a card.
- The lists on a page of their own.
