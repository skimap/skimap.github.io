# The shots

Every shot is the real app, filmed by `film.mjs` (`node video/film.mjs --shot <name>`); what it opens and taps is in `shots.mjs`. The numbers are in `FACTS.md`: read them
again on the day of the render. Rough takes were filmed on 24 December from a build of this branch, against the live map files. The final takes come from the live site.

The lines are starts, not the film: the storyline (plan, task 5) picks, orders and rewrites them. None is longer than 7 words.

| Shot | What the viewer must understand | Opens | Taps | Line on screen | What proves it |
|---|---|---|---|---|---|
| `hook` | A run marked blue has a red stretch | `/#16.2/47.1968/12.6785` | the section at 47.197463, 12.678307 | `Kéknek jelölik. Itt mégis piros.` | FACTS.md, the opening case: marked blue, 33.5 % on average, red from 25 % (`PISTE_LIMITS`) |
| `known` | The number comes from people who skied it | the same | the card, pulled up | `16 felvett lesiklás mutatja.` | the card's own last line; `passes` of the section |
| `route` | It can plan a way that stays on blue | `/?from=47.40089,12.64633&to=47.39038,12.63523&mode=fastest` | `Kékig` | `Csak kék pályán a völgybe? Megmutatja.` | the card: 11 minutes and 41 % at the steepest, then 14 minutes and 22 % (`route/graph.ts`, `GRADE_LIMIT`) |
| `sun` | It shows when a slope is in the sun | `/#14.8/46.1022/12.5063/sun` at 8:00 | the time slider | `Hol süt a nap?` | `sun.bin`; an estimate from the terrain, said on the screen |
| `sunny` | The route planner can prefer the sun | `/?from=46.10331,12.50155&to=46.1052,12.5107&mode=fastest#15/46.1046/12.5063/sun` at 11:00 | `Inkább napos úton` | `Kérj odáig napos utat.` | the route jumps to the run beside it: ≈95 % in the sun instead of ≈25 %, 1 minute longer, with the forecast for 26 December |
| `offline` | It works without signal, once saved | `/#13/47.2000/12.6830` | `Menü`, `Offline térképek` | `Térerő nélkül is, ha előre mented.` | the sheet: `Mentés offline használatra · 22 MB` |
| `ride` | It leads the way | as `route`, `mode=blue` | `Indítás` | `Megmondja, merre tovább.` | the bar at the bottom; the place is made up |
| `install` | It can be on the home screen | `/#13/47.2000/12.6830` | `Menü`, `Offline térképek` | `Androidon:` | `Alkalmazás telepítése` |
| `resort` | What is still missing | `/?terep=hochkar` | | `9 még hiányzik.` | the page: 17 of 26 |
| `friends` | A tap sets the meeting point, everybody comes | a group on this machine, made-up names | `Barátok`, `Találkozó kiválasztása a térképen`, the map | `Találkozzunk itt!` | the group's card: `Mindenki ott lesz kb. 7 perc múlva` |
| `areas` | All the ski areas you skied in, on one map | `/?add=1`, a server on this machine with the owner's files | `Síterepeim` | `A te síterepeid.` | `day/myAreas.ts` counts them from the recordings |
| `missing` | Many places rest on one recording | `/#15/47.3490/12.5680` | nothing | `Sok pályáról csak egy felvételünk van.` | FACTS.md: 4,235 of 9,431 sections (45 %); 39 of the 40 sections around this place |
| `add` | Adding a day is a file and two taps | `/?add=1`, a server on this machine | the file, `Felteszem a térképre` | `Add hozzá a te síelős napodat!` | `DaySheet.tsx`; the file is checked on the phone first; signing in is needed; on the map after the nightly update |
| `flight` | One name brings you to your ski area | `/#6.2/47.2/12.6` | the search, `Kaprun` | `Keresd meg a síterepedet!` | 56 ski areas with recorded days |
| end | Where to go | none: a title card, not the app | none | `siterkep.hu` | |

## Before the final takes

- **`add` uses the owner's own ski day** (Hochkar, 23 December 2026; `--gpx FILE`, never committed). It shows the name of the ski area and, further down, the date: ask the owner before the film shows them. Without `--gpx` the shot uses the made-up file of the tests, which must not be in the film.
- **`known` shows the total only.** The runs under the opening section were recorded by other people, so the single runs are not shown.
- **`sun`** and **`sunny`** need a day with sun in the forecast: set `at` in `shots.mjs` to one. Under clouds the app says so, and does not plan by the sun.
- `route` shows the closing time in the 12-hour form (`04:00 PM`) because of the browser that films. Film it with a Hungarian system, or leave that part of the card out of the frame.
- `friends`: the positions are sent by the script, so the film may show that friends appear on the map, not claim a true day.

## The style

The owner, 24 December: "the showcase style like for umbrelOS 2.0", and after a first sample: "Doesn't have to be this direct of a copy, more like presentation". So their way of presenting, our own look. (Read off umbrel.com/umbrelos and its clips; the launch trailer itself was not watched, only its page opened.)

- **One idea per scene**: a big, calm line alone on the screen; it moves up, the app comes in under it and proves it; then the one or two numbers, large.
- **Our look**: snow white, quiet height lines behind everything, the app's ink and blue. The height lines are drawing, not a real place. No tilted phones, no evening mountains.
- **The app is cut to the part that matters** and shown straight and large, because the film is watched on a phone.
- **Numbers change in front of the viewer**, from what the app said before to what it says after, never through values it did not show.
- **Movement**: things arrive fast and settle slowly. No bounces, no flashes, no spinning.
- What is inside the frame stays the app as filmed.

## The sound

The owner, 24 December: "Could add some sounds and music." Both are made by `sound.py`, from sine waves and noise, so no licence is needed. The film must still work without sound: a sound never says something the picture does not.

- **Music**: calm mallets over soft chords, 120 beats a minute, so a cut on a whole second is on the beat. The beat comes in with the first picture of the app and stops for the last two seconds.
- **Sounds** only where something happens on the screen: a picture comes in, a finger taps, a line draws itself, a number changes. They are quieter than the music.
