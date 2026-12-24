# The film: "Kéknek jelölik"

Picked by the owner on 24 December from `STORYLINES.md`; the sun, the friends and the ski areas came in on the same day, at the owner's wish. 44 seconds, 30 fps, 1080x1920 (`index.html`) and 1080x1350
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
| 0–8 | **Kéknek jelölik. Itt mégis piros.** then **16** felvett lesiklás mutatja | `hook`: a tap on run 1 opens its card; `known`: the card scrolls to "16 felvett lesiklás alapján" | `FACTS.md`, the opening case: marked blue, 33.5 % on average over this 120 m; 16 recorded runs |
| 8–14 | **Hol süt a nap?** then **12:10**, Sárga: napos, ha derült az ég. Becslés. | `sun`: Turracher Höhe on 24 December, the slider goes from 8:00 to 12:10 | the app's own layer, computed from the terrain; the app says that no forecast was loaded |
| 14–19 | **Inkább napos úton?** then **≈85 %** napon, ugyanannyi idő alatt. Becslés. | `sunny`: the same place at 12:00, the switch; the new way draws itself | the app's own route card; it also shows that this way is steeper at its steepest (≈61 %, not ≈56 %) |
| 19–26 | **Találkozzunk itt!** then **≈7 perc** és mindenki ott lesz. Kitalált barátok. | `friends`: a tap sets the meeting point, two friends move closer | made-up friends on a test server, said on the screen; the app adds up what their phones send |
| 26–31 | **A te síterepeid.** then **5 síterep**, 5 síelős nap, 95 km | `areas`: "Síterepeim" with the owner's five recordings | the app counted them from the files; the owner agreed to show them |
| 31–36 | **Innen már van felvételünk**, the names roll by; then **Sok pályáról csak egy felvételünk van.** | a list of ours, not the app; `missing`; the beat stops | names: `areas.json`, `tracked`. No count is shown: wide regions stand beside the areas inside them. `FACTS.md`: 4,248 of 9,404 sections rest on one recorded run |
| 36–40 | **Ilyen meredek volt a napod.** then **Add hozzá a tiédet!** | `add`: the owner's day draws itself; a finger on "Felteszem a térképre" | the app reads 19 runs from the file |
| 40–44 | **siterkep.hu** Add hozzá a síelős napodat! Egy GPX-fájl és egy belépés kell hozzá. | the app shrinks into its icon; credits | `InfoSheet.tsx` |

Changes between scenes: the card leaves left, falls, fades, opens like a lens, shrinks into the icon.

## The sound

`sound.py` with `cues.json`: 120 beats a minute, sounds on the taps, the numbers and the drawn lines. No beat while the film says that recordings are missing (31–36 s); it is back with the ski day.

## Making it again

1. `node video/facts.mjs --write`; changed numbers go into the scenes.
2. The takes, each with `--keep`: `node video/film.mjs --shot hook --size 1620x2880`, the same for `known`; `sun` and `sunny` with `--size 1080x2160`; `missing` without `--size`; `friends`, `areas` and `add` against a build and the servers of `local_servers.py` (its first lines say how; `areas` needs the recordings and the token it prints), `add` with `--fps 60`.
3. `node video/prepare.mjs`, `node video/make-roots.mjs`, then HyperFrames 0.10.68 in `video/` and in `video/feed/`: `check`, `render --quality delivery`. Set `HYPERFRAMES_NO_TELEMETRY=1`.
