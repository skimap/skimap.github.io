# Four short clips

Each says one thing more fully than the long film (`../lejto/`), for one group of features. 18.9 s, 1080x1920, and each runs into itself: the last picture is the first one. The owner asked for them on 24 December (idea 32 of `docs/ux/2026-12-24-look-pass.md`).

| Clip | It begins and ends on | The app shows |
|---|---|---|
| `sun` Hol süt a nap? | a slope that turns gold as the sun comes up, and back | `sunday`: the slider from 8:00 to the evening; `suncard`: from when until when a slope has sun; `sunny`: the sunny way, and the other one in grey |
| `friends` Merre van mindenki? | three skiers far apart, who meet | `meet`: an invitation and a name, "Hol találkozzunk?", when everybody arrives |
| `signal` Eltűnt a térerő? | the bars of a phone go out, and come back | `offline`: saving an area; `nosignal`: the map and a slope's card; `rideoff`: a route, all without a network |
| `day` Hiányzik egy pálya? | a slope solid where somebody has skied, dashed where nobody has | `gaps`: what is missing on the Hochkar; `add`: the owner's own day, with their yes |

- `clips.mjs`: words, takes, cameras and touches; `clip.js`: the drawings and what all four do; `build.mjs`: puts each together in `out/` (never committed).
- **True as in the film** (`../SPEC.md`, part E). The sun clip has a date and is an estimate, and both are said. Names in `friends` are made up, and that is said. `nosignal` and `rideoff` are filmed with the browser's network switched off, on areas saved before by the app's own button. "8 pálya" needs a map build with this version of `tools/resorts.py`: film `gaps` again after it, without `--resorts`.
- The music is the film's own tune, seven bars of it, never the same seven.

## Making them again

```
node video/save-area.mjs DIR '#14.6/47.1985/12.6825' --site http://localhost:5199    # Kaprun, for nosignal
node video/save-area.mjs DIR2 '#14/47.3957/12.6408' --site http://localhost:5199     # Saalbach, for rideoff
node video/film.mjs --shot nosignal --profile DIR --size 1620x2880 --keep --site http://localhost:5199    # rideoff with DIR2; sunday, suncard, gaps, meet without
node video/clips/build.mjs [sun friends signal day]
python3 video/lejto/score.py video/footage/vsco video/clips/out/sun/assets/made/sound.wav sun             # and the other three
```

`offline`, `sunny` and `add` are the film's own takes. `meet` needs `local_servers.py`. Then HyperFrames in each `out/` folder, as for the film.
