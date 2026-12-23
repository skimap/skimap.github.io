# Runs

`runs.geojson` (git-ignored) holds the official downhill runs near the map's ski areas. The
surface stage matches measured segments to them to name them and to compare the measured grade
with the signed one. Refresh it with `python tools/fetch_runs.py` after adding ski areas.

Source: [OpenSkiData](https://openskidata.org), built from OpenStreetMap.
© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the
[Open Database License (ODbL 1.0)](https://opendatacommons.org/licenses/odbl/1-0/).

Besides the runs near the map's ski areas, the file holds those of every ski area with a recorded descent
(`--gpx`, see `tools/tracked_areas.py`); each run counts for its smallest ski area only.
