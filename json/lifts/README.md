# Lifts

`lifts.geojson` (git-ignored) holds the lifts near the map's ski areas. The renderer uses it to
tell lift rides from skiing; without it, lifts are only guessed from climbing, and rides down a
gondola show up as black runs. `merge.py` fetches it when it is missing; refresh it with
`python tools/fetch_lifts.py` after adding ski areas.

Source: [OpenSkiData](https://openskidata.org), built from OpenStreetMap.
© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the
[Open Database License (ODbL 1.0)](https://opendatacommons.org/licenses/odbl/1-0/).

Besides the lifts near the map's ski areas, the file holds those of the ski areas with a recorded descent,
as listed by `tools/fetch_runs.py --gpx` (run it first); each lift counts for its smallest ski area only.
