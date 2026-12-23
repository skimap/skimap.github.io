# Map rotation, and slope and lift names

Status: decisions noted 2026-12-22 for the next session. Owner request: "Map should also be rotatable and lift and
slope names should be toggleable."

## Today
- Rotation is switched off on purpose in `frontend/src/components/MapView.tsx` (`dragRotate: false`,
  `touchZoomRotate.disableRotation()`).
- The map draws **no** slope or lift names, so there is nothing to toggle yet. The names exist in the build's inputs:
  5197 of 7083 runs and 1452 of 1609 lifts near the tracked resorts have one, and the Europe files carry them too.
- Lift lines are drawn only where a recorded track rode them (`pieces-lifts`).

## Decisions: rotation
1. Phone: twist with two fingers. Laptop: right-drag or Ctrl-drag. MapLibre's own threshold stays, so a pinch does not
   turn the map by accident. No tilt (3D) in this round.
2. A **compass button** sits under the location button and shows only while the map is turned. A tap turns north up. It
   needs a hu and an en label, and the reduced-motion setting makes the turn instant.
3. Moves made by the app (search, show a day, route fit) **keep** the current rotation. MapLibre's `fitBounds` turns
   north up unless it is given `bearing`, so check every call.
4. The location cone must point the right way on a turned map (`LocateControl.tsx` marker).
5. The rotation is not remembered and not put in shared links. The Studio map stays north up.

## Decisions: names
1. **Two switches in the Layers panel:** "Slope names" and "Lift names". Both start on and are remembered on the device.
2. **Data:** a new `names` layer in the Europe tiles with every named run and lift, tracked or not (name, else number;
   kind; difficulty). The Europe tiles are **not** saved offline yet; the offline plan
   adds them, and the names come with them. The data is built together with segmenting task 1 (one contract for `tools/europe.py`).
3. **Drawing:** text along the line, slopes from zoom 14, lifts from zoom 13. Names that would overlap are left out by
   MapLibre. Runs made of several pieces get one name per stretch, not one per piece.
4. **Lift lines:** a name needs a line to sit on, so lifts without a recorded ride get a thin grey line. It follows the
   "Lift names" switch.
5. Names fade with the other layers while a day or a report is shown, and sit under route labels.

## Tasks
1. Rotation and the compass button (frontend only).
2. The `names` layer in `tools/europe.py`, then the map layers and the two switches.

Tests: pure functions and style tests as usual, plus a smoke step that turns the map, checks the compass, and toggles
each kind of name at 390 and 1280 px.
