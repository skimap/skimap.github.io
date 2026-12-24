# Truth check, 24 December 2026

Every picture of the app was filmed from the app itself. Labels and numbers of ours beside what the live site and its files said the same day:

| Scene | In the film | Live | Same |
|---|---|---|---|
| hook | marked blue, average red | `segments.json`, section `7d11b96438-36`: signed blue, 33.5 % average; the app rounds to 34 % | yes |
| hook | 16 recorded runs | `segments.json`, `passes` 16 | yes |
| sun | 8:00 to 12:10, yellow = sunny when the sky is clear | the app's own layer on siterkep.hu, 24 December | yes |
| sunny | ≈85 %, no longer | siterkep.hu, the same link at 12:00: 9 perc before and after, "≈85% napon, ugyanannyi idő alatt · becslés előrejelzés nélkül" | yes |
| friends | ≈7 minutes | the app's own words; the friends and their times are made up, said on the screen | yes |
| areas | 5 ski areas, 5 days, 95 km | the app counted them from the owner's files | yes |
| names | the recorded ski areas | `areas.json`, read by `prepare.mjs` on the day of the render; no count shown | yes |
| missing | "sok pályáról csak egy" | `segments.json`: 4,248 of 9,404 sections (45 %); the number itself is not shown | yes |
| day | 19 runs, Hochkar | the app read them from the owner's file | yes |
| end | credits | `InfoSheet.tsx` | yes |

Where the pictures come from: `hook`, `known`, `sun`, `sunny`, `missing` from siterkep.hu. `friends`, `areas` and `add` from a build with the servers of `local_servers.py`, so that nothing was sent to the real ones; all show the live map's data. **`areas` shows the shorter names of pull request 49 ("Kaprun", "Fanningberg"): the film is posted only when that is live.**

Said in the film: times and sun are estimates; the friends are made up; a file and signing in are needed. Not in it: a real person's position, name or face, anybody else's ski day, words like exact, official, safe. Seen in it and true: the sunny way is a little steeper than the fastest one; the film does not say otherwise and does not say easier.

The 24 December film shows the sun without a forecast, because the weather service refused this machine that day; the app says so on the screen.

Known and accepted: for YouTube Shorts and TikTok some words stand too near the edge. The film is made for Facebook.
