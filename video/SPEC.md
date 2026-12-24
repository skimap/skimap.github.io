# The film: "Kéknek jelölik"

Picked by the owner on 24 December from `STORYLINES.md`. 36 seconds, 30 fps, 1080x1920 (`index.html`) and 1080x1350
(`feed/index.html`, made by `make-roots.mjs` from the same scenes; `assets/film.css` lays them out again).
It must work without sound. Nobody speaks.

## The look

One line at the top, which gives its place to one number; below it the real app, large and straight. Nothing else.

- Ground `#f6f8fb` with quiet height lines, a drawing that moves slowly and shows no real place. Ink `#141a26`, second ink `#4a5263` (`frontend/src/index.css`).
- Strong colours only where they mean steepness, from `frontend/src/legend.ts`: blue to 25 %, red to 40 %, black above. The one exception is the site's name, in the app's own blue `#1d73d8`.
- Inter (`assets/fonts/`, with ő and ű). Lines 80 to 100 px, numbers 184 px, the smallest words of ours 28 px.
- Upright, words stay between x 120 and 888, from y 292 down, clear of what Facebook draws over a reel.
- The app's picture is never redrawn. Around it: the camera, a light on one row while the rest steps back, a finger where the tap was.

## The scenes

| s | Words | Picture (shot in `shots.mjs`) | True because |
|---|---|---|---|
| 0–6 | **Kéknek jelölik. Itt mégis piros.** | `hook`: a tap on run 1 opens its card; the light goes to "Kitáblázott" blue → "Átlagosan" red | `FACTS.md`, the opening case: marked blue, 33.5 % on average over this 120 m |
| 6–10 | **16** felvett lesiklás mutatja | `known`: the card scrolls to "16 felvett lesiklás alapján" | `FACTS.md`: 16 recorded runs |
| 10–16 | **Csak kék pályán a völgybe?** then 41 % → **22 %** legmeredekebb, 11 → **14 perc** becslés | `route`: from the fastest way to "Kékig" | the app's own route card |
| 16–20 | **Sok pályáról csak egy felvételünk van.** then **45 %** a pályaszakaszokból egyetlen felvételre épül | `missing`; the beat stops | `FACTS.md`: 4,248 of 9,404 sections |
| 20–28 | **Ilyen meredek volt a napod.** then the colour key and **19 lesiklás** | `add`: the owner's day draws itself, at half the app's speed | the app reads 19 runs from the file |
| 28–32 | **Add hozzá a tiédet!** Egy GPX-fájl és egy belépés kell hozzá. | `add`: "Felteszem a térképre", then "a mai esti frissítés után kerülnek a térképre" | the app's own words |
| 32–36 | **siterkep.hu** Add hozzá a síelős napodat! | the app shrinks into its icon; credits | `InfoSheet.tsx` |

Changes between scenes: the card leaves left, falls, fades, opens like a lens, shrinks into the icon.

## The sound

`sound.py` with `cues.json`: 120 beats a minute, sounds on the taps, the numbers and the drawn lines. No beat while the film says that recordings are missing (16–20 s); it is back with the ski day.

## Making it again

1. `node video/facts.mjs --write`; changed numbers go into the scenes.
2. The takes, `node video/film.mjs --shot hook --size 1620x2880 --keep`, the same for `known`; `missing` and `route` without `--size`; `add` with `--fps 60` and the servers of `local_servers.py`, started again before each take.
3. `node video/prepare.mjs`, `node video/make-roots.mjs`, then HyperFrames 0.10.68 in `video/` and in `video/feed/`: `check`, `render --quality delivery`. Set `HYPERFRAMES_NO_TELEMETRY=1`.
