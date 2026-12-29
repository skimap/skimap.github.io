# A tilt indicator that stands out

**Why:** the owner finds the sideways tilt of a slope section too subtle. The small yellow arrows have one size for every tilt, can vanish when zoomed out, and the card names the tilt last, where its footer cuts it off. The owner picked this version from a mockup of four.

## What people see

- The low edge of the chosen section is a yellow band with a dark and a white edge and dark chevrons that point down, like a sign on a road bend. It lies just outside the section, so the steepness colours and the travel arrow stay clear.
- The band is 11, 15 or 20 px wide: under 10 %, from 10 %, from 20 % of tilt. The same width at every zoom.
- In the card a picture of a skier on a tilted slope sits right under the two steepness tiles, with "Leans to the right · 14%" and the sentence about the metres. The picture is steeper than the slope is (1.5 times, 7 to 30 degrees), or a gentle tilt could not be seen. The direction row moves down.
- A level or rough section, a link and a flat area have no band and no picture, as before.

## Approaches

- **The map build measures the low edge** (chosen): rays from both ends of the centre line to the low side find two places on the section's outline, and the stretch of the outline between them is the edge; rays in between, to both sides, tell which way round is the low side. Exact, never crosses the section, and nothing to compute on the phone. About 6 seconds for all 1,158 tilted sections, 9 % more in `segments.json` over the network.
- The app measures it from the map tiles: a tile holds only its piece of a section, and only the tiles in sight are there.
- The centre line moved out by half the average width, as the arrows did: wrong wherever the width changes. It stays as the fallback for a map from an older build, so the app can go out before the next map build, and saved offline maps work.

## Constraints

- `code_key('tools.build_surface')` covers every module that file imports: a change there computes every area again. So the edge is added in `tools/build_tiles.py`, by a module that the surface stage does not import, from two files that stage leaves behind (`segments.json`, `drawn_segments.geojsonl`).
- `line` stays in `segments.json`: an app that has not updated yet draws its arrows from it.
- A failure leaves the map without the measured edge, never without a build.
