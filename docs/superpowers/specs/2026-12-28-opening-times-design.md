# What is open: lifts, slopes and huts

Approved by the owner on 28 December 2026, as a bullet list.

## What and why

Somebody choosing where to ski, or standing at a crossing, wants to know what runs today. The map said nothing about it, and the card of a hut said "We don't know if it is open now".

## Sources

| What | From | How good |
|---|---|---|
| Lifts and slopes, open or closed | [LiftRadar](https://liftradar.eu/api), CC BY 4.0 | about 790 resorts list single lifts. It reads them three times a day (about 8:20, 9:40, 13:40), so a lift that stops at 11 is still "open" until the afternoon |
| Hours of a lift | [Open Data Hub](https://opendatahub.com) of South Tyrol, CC0 | South Tyrol and its neighbours only |
| Hours, website and phone of a hut | OpenStreetMap, ODbL | about one in ten has hours |

Nobody publishes whether a hut is open at this moment, so the card never says that.

## Rules

- **A wrong mark is worse than none.** A lift or slope is marked on the map only when it is tied to exactly one place there. LiftRadar gives the length and the two end heights that it measured on the same OpenSkiMap data, so these three numbers find the place, not the name. The others are only in the resort's list.
- **Every statement carries its time.** Today's report: "15 of 23 lifts open, as of 13:40". Yesterday's: "Yesterday at 13:40, 15 of 23 lifts were open". Older ones carry the date, and after a week nothing is shown.
- Where the resort's own report is from an earlier day than LiftRadar's reading, the resort's time counts. Not for the Open Data Hub (South Tyrol, Dolomites): its time is that of the last change, so LiftRadar's reading counts. The same for intermaps (on 1 January 2027, 43 of its 107 open resorts had last edited their list on an earlier day, nearly all with their lifts running), as long as a lift is open and the edit is at most 14 days old.
- Only today's report marks the map, and only one made after 09:00 at the resort: earlier, a closed lift may only not have started yet. A resort that is closed altogether is not marked: in summer the whole map would be faint.
- Closed and "being prepared" are both faint. What is unknown looks as before.
- The switch "Closed lifts and slopes faint" is in the layers sheet, on at first, and kept.
- No status on the card of a lift pass over many valleys, and none in the embedded map, as with the weather.
- The route planner does not look at the status yet.
- The server asks LiftRadar for one file at most once an hour, with its ETag, and names itself and the site, as LiftRadar asks. The phones never ask LiftRadar.

## Parts

| Part | Where |
|---|---|
| The list of names and measures, made by hand once or twice a winter | `tools/status_names.py`, `tools/status_names.tsv.gz` |
| Ties them to the map in each build: `status/<hash>.json` for each ski area, its hash in `areas.json` | `tools/status_match.py`, `tools/build_tiles.py` |
| Asks LiftRadar and hands out a short answer: `GET /status?resort=at/hintertux` | `live/status.py`, `live/server.py` |
| Hours, website and phone in the list of huts | `tools/hut_info.py`, `tools/huts.py` |
| Reads both, and says what is closed | `frontend/src/status/` |
| The tile on the resort card; the line on the slope cards; the hut card | `ResortStatus.tsx`, `StatusNote.tsx`, `HutSheet.tsx` |
| The veil over closed slopes, and faint lifts | `frontend/src/map/closed.ts`, `style.ts` |

## Approaches

- **Tie the names to the map in the build, ask for the status on our server: chosen.** The build has the newest OpenSkiMap data, so an edited lift keeps its mark. LiftRadar gets one ask an hour however many people look.
- The phone asks LiftRadar itself: no server update, but every visitor's address would go to a third party, and its small server would carry our visitors.
- Reading the resorts' own pages: fresher, but hundreds of different pages that change, and their terms.
- Tie by name in the phone: no build change, but only two thirds are found, and "Sonnenbahn" is found in the wrong valley.

A veil in the colour of snow is drawn over closed slopes instead of changing each slope's own colours: one layer works for the recorded sections and for the dashed lines alike.
