# The film "A térkép" (the map)

A film of about two minutes, 1080x1920, Hungarian. It shows what the site can do and asks people to add their ski days. **Its look is the site's own:** the real app fills the screen, and the film speaks on one white card like the app's sheets. A new picture comes up as a sheet does.

The other films (`../SPEC.md`, `../lejto/README.md`) share only `../film.mjs`, `../local_servers.py` and the letters with it.

## Rules of the words

- **Long enough to read:** a line stays 1.2 s and one second more for every 14.5 letters, never less than 4 s (`build()` in `script.js`). `render.mjs` prints the time of every line, and says when one is too wide.
- **Read first, then look:** one line at a time, always on the card in the same place; the app moves after the line can be read (`go`).
- **Only one meaning:** see the table. The steepness colours are used only for steepness; where the app uses other colours, the card says what they mean.
- Nothing of ours looks like a button: a film cannot be tapped. No app is named. Friends are made up, and the film says so.

| Line | What it must not be taken for | So it says |
|---|---|---|
| A szín a mért meredekség, nem a tábla színe | blue and red as the resort marks them | the difference, before any colour matters |
| Síelők GPS-nyomvonalaiból | "felvétel" sounds like a video | "nyomvonal" everywhere |
| 100 méter előre, 34 méter lefelé | 34 % as 34 degrees | what a per cent is |
| Itt átlagosan 34 % | the whole run is red, or the resort is wrong | "ezt a 160 méteres szakaszt" |
| Narancs: ott napos, kék: ott árnyékos | blue as an easy run | its own key |
| Legfeljebb 22 %-os | an average, or a promise that it is safe | "legfeljebb", and only the number; the last card says that the signs on the spot count |
| Csak az látszik, aki megosztja a helyét | the app follows people | sharing is a choice |
| Mentsd el indulás előtt | the map works offline by itself | the condition comes first |
| 8 pályáról még nincs GPS-nyomvonal | the runs are closed, or not on the map | what is missing, and what the dashed lines are |
| A lesiklásaidat bárki láthatja, a nevedet nem | nobody sees the day | who sees what |

## Why each number is true

`../FACTS.md` (section of run 1), the app's own cards in the picture (160 m, 34 %; 41 % and 22 %, 11 and 14 minutes; 25 and 17 runs at Hochkar), `frontend/src/legend.ts` (25 and 40 %), `day.publicNote` in `frontend/src/i18n.tsx` (what others see). The map changes every night: before posting, film `section`, `route` and `missing` again if their numbers have changed, and `sun` for a day with sun in the forecast.

## Making it

Takes of the two films share names (`route`, `sun`, `add` ...): empty `video/footage/` before filming the other one.

1. The takes, each with `node video/film.mjs --film terkep --keep --shot NAME`: `search`, `section`, `sun`, `route`, `offline`, `missing`, `end`. `section` is the slow one, about ten minutes.
2. `friends`, `pick`, `add` and `areas` also need `--site http://localhost:5199`, a build and the servers of `../local_servers.py`, and a `map_data.json` beside the build (`https://siterkep.hu/map_data.json`). `areas`: servers started with the owner's files, `--token` the first token. `add`: servers started without files, `--token` the token called empty, `--gpx` the owner's day.
3. `node video/terkep/render.mjs --at 3,20` for single pictures (`video/renders/`).
4. `python3 video/terkep/score.py SAMPLES video/renders/terkep.wav` (its first lines say what SAMPLES is).
5. `node video/terkep/render.mjs --out video/renders/terkep.mp4 --sound video/renders/terkep.wav`

Recordings, takes and finished films never go into the repository.
