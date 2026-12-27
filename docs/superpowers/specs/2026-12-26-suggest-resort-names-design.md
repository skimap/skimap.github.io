# Names for the ski areas that have none

About 640 of the European ski areas have no name on OpenStreetMap. The app calls them after their lift or the nearest town (`tools/unnamed.py`). People who know the real name can suggest it; the owner decides.

## What it does

- **On the card of a place without a name of its own** (`unnamed` in `areas.json`, also one called after its lift) a button, "Know its name? Suggest it", opens one text field. It says that the name is checked first.
- **Who:** signed-in people, like reports. 5 suggestions a day per account, 10 per address, at most 200 waiting. Owners and editors have no daily limit. A second suggestion for the same place replaces the person's first one.
- **The owner** finds the suggestions in Reports: what the place is called now, its country, a button that shows it on the map, a field with the text to correct, Approve and Reject. The approved names are listed below, with Take back. New suggestions use the owner notification, at most one in ten minutes.
- **The map** has an approved name from its next build on.

## Rules

- The text of a rejected suggestion is deleted and is not in the log. Nobody is shown who suggested a name, the owner neither. A suggestion goes with its account; an approved name stays.
- A name from OpenStreetMap wins: an approved name only fills an empty one.
- A place is found by its OpenSkiMap id **and** its position. Most nameless areas have a generated id, which may change; then the nearest nameless area within a kilometre gets the name. An id that is not where the owner was shown it is not used.
- The address of a shared link does not depend on the name. It stays.

## Parts

| Part | Where |
|---|---|
| Suggestions and approved names, limits, export key `names` | `day/names.py`, `day/server.py` |
| The names in the map build, after the cached Europe stage, so that an approval does not compute Europe again | `tools/fetch_day.py`, `tools/area_names.py`, `tools/build_tiles.py` |
| The owner's list | `frontend/src/components/NameIdeas.tsx` in `ReportsSheet.tsx` |
| The button and the field | `frontend/src/components/SuggestName.tsx` on the ski area's card |

## Approaches

- **Through the map build (chosen).** One source for the map, the search, the card, the link pages and offline use. A name appears with the next build.
- The app asks the day server for the approved names when it starts: at once on the map, but one more request for everybody, and the link pages and pictures would still wait for a build.
- Sending people to edit OpenStreetMap: good for everyone, but few visitors would do it.
