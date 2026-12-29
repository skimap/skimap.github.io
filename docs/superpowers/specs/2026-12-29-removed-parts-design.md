# What the cleaning removed, in the Studio

Editors see what the automatic cleaning took off a ski day, why, and can put a part back. It works for every day whose original is stored.

## Rules

- **A removed part** is a stretch between two kept runs (or before the first, after the last). A stretch is divided at its climbs of 15 m or more. Pieces under 30 m join their neighbour. Its reason is one of `lift`, `flat`, `slow` (falls, but too slow to be skiing), `short` (under 30 m of drop or 150 m), `road`, `jump` (points thrown away as GPS errors beside a kept run).
- **Private ends are never sent.** What the 300 m cut takes off is not in the answer, has no reason and cannot be put back; the answer only says that there was one. A put-back span is applied after that cut, so no span can bring those points back.
- **A part is named by its time**, in seconds from the recording's first point: no clock time leaves the server or is stored. `uploads.restored` holds the spans that were put back.
- **Putting back** cleans the original again with those spans forced in, and carries flags, reports, trims and cuts over by time as `day/reclean.py` does. `reclean` reads the same spans, so a later cleaning keeps them. The chosen part shows even where an older trim or cut would cover it. When the trims cannot be carried over, it is refused and nothing changes.
- **Undo** puts the spans, flags and edits back. An older change of the trims is not undone while a later put-back stands (its indices would be about other points).
- **The numbers.** `uploads.cleaned` = [metres recorded, metres of drop lost, metres of drop kept]. Lost is the net drop of the `flat`, `slow` and `short` parts. The list warns when at least 60 m and 15% of all the drop is lost.

## Screens

- File card: "2,1 / 23 km" (kept of recorded) in its second line, and a switch "Kivett részek" that stays as it is from file to file.
- Map: removed parts as grey dashed lines under the kept track. A tap on one makes it blue and the card says the reason, the length and the drop, with "Visszatesz".
- List: the warning "Sok lesiklás hiányzik" puts a file in the group that needs a look.
