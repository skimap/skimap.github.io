# Truth check, 24 December 2026

Every picture of the app was filmed from the app itself. Labels and numbers of ours beside what the live site and its files said the same day:

| Scene | In the film | Live | Same |
|---|---|---|---|
| hook | marked blue, average red | `segments.json`, section `7d11b96438-36`: signed blue, 33.5 % average; the app rounds to 34 % | yes |
| hook | 16 recorded runs | `segments.json`, `passes` 16 | yes |
| route | 41 % and 11 minutes, then 22 % and 14 minutes | siterkep.hu, the same link opened again in the afternoon: 11 perc, 41 %; 14 perc, 22 % | yes |
| missing | 45 % on one recorded run | 4,248 of 9,404 | yes |
| day | colour key 25 and 40 % | `frontend/src/legend.ts` | yes |
| day | 19 runs, Hochkar | the app read them from the owner's file | yes |
| end | credits | `InfoSheet.tsx` | yes |

Where the pictures come from: `hook`, `known`, `missing` from siterkep.hu. `route` from a build of the live code with the fix of pull request 45: on the slow filming machine the live page went blank, which that fix ends. `add` from a build of the live code with the servers of `local_servers.py`, so that nothing was sent to the real ones. Both show the live map's data.

Said in the film: the route's time is an estimate; a file and signing in are needed; a new day is on the map after the nightly update. Not in it: anybody's position, name or face, anybody else's ski day, words like exact, official, safe.

Known and accepted: for YouTube Shorts and TikTok some words stand too near the edge. The film is made for Facebook.
