# Sunny routes, your ski areas, a page per ski area, and one film

The owner, 24 December: "showcase of resorts that have tracks, emphasis on the sun features and the group features", then "Your ski areas and sunny routes. I like the new shots. It should be integrated into it", then "It should be more like a toggle like prefer sunny routes. Then A for the second".

Approved by the owner on 24 December: "You should do the per resort page like in some old plans too. Approved and build." The old plan is `2026-12-06-segment-surfaces-design.md`: "the official-vs-measured page and resort pages. The owner likes both and they come later; per-segment results will feed them." Part 3 below was written after that answer, so its details are the builder's proposals.

## Why

The film should show skiers what the map gives them (sun, friends, their own ski areas), not only ask for recordings. The two new things are useful outside the film too, and are built and live before they are filmed.

**Goals:** a switch in the route planner that prefers sunny slopes; a view of all ski areas somebody has skied in, with a picture to share; one film of about 42 seconds.

**Non-goals:** the app choosing the destination ("Vigyél a napra!", offered and not picked); a preference for sun in the group's meeting point; seasons or rankings in the ski areas view; any change on the day server; static pages for search engines (the page is part of the app, with its own address).

**A failure even if it works:** the switch looks broken because nothing changes; the app says "sunny" under clouds; the shared picture gives away when somebody was where.

## Approaches

**Sunny routes.** (A) One tap, the app finds the nearest sunny run: in 81 % of 945 starts there was one within 40 minutes. (B) **A switch in the planner: picked by the owner.** Its limit was measured and said: with a strong preference for sun, 6 % of 360 trips between two random points had a clearly sunnier way. So the design makes the switch tell something every time, also when the way stays the same.

**Your ski areas.** (A) **On the map, with a picture to share: picked by the owner.** (B) Only a picture made from the list of days.

## 1. The switch "Inkább napos úton"

```
 Leggyorsabb   Kékig   Pirosig   Felvonók nélkül
 Inkább napos úton                          ( o)
 A felvonók zárnak                        16:00
 30 perc · 1 felvonó · érkezés 10:31
 legmeredekebb 38%
 100% napon · 1 perccel hosszabb · becslés
```

- A switch in a row of its own (en: `Prefer sunny slopes`), so it is not hidden at the end of the chips on a phone. It works together with Leggyorsabb, Kékig, Pirosig and Felvonók nélkül. Off at first; the choice is kept on the device. Where the area has no sun data, the line says `Erre a területre még nincs napadat` (whether there is any is only known once a start is chosen).
- **The way:** time in the shade counts more than time in the sun, at the hour the skier gets there. The sunnier way is taken when it has at least 10 points more sun and is at most 10 minutes longer. It must also have more sunny metres than the plain way, at least three quarters of its slopes and at most a minute more walking (else a lift ride counted as "100% sunny"), and of several such ways each extra minute has to bring 2 points. Measured this way on 235 random trips in eight areas: 27 (11 %) got a sunnier way, typically 1 to 4 minutes longer. A limit on steepness always holds first.
- **What it says,** under the summary, whenever the switch is on:
  - a sunnier way: `≈{n}% napon · {m} perccel hosszabb · becslés` (rounded to 5 %)
  - the same way: `≈{n}% napon, nincs jóval naposabb út · becslés`
  - thick cloud in the forecast: `Felhős idő várható, a napot nem számoltuk`
  - before sunrise and after sunset: the way is chosen for 10:00 of the next day with sun, and the line says so: `Most nem süt a nap. Holnap 10:00-kor: {n}% napon · becslés` (added while planning: without it the switch would do nothing for somebody planning in the evening)
- **Sun** is what the sun view already knows: the skyline with mountains and trees, and the forecast when there is one. Stretches it knows nothing about count as neither, and are left out of the percentage. With no forecast the line ends in `becslés előrejelzés nélkül`.
- It stays on while a route is followed and planned again on the way. A shared route link carries it (`sun=1`); older links work as before. In a group everybody uses their own switch.
- Works offline where the area is saved.
- The sun data and the planner's network are matched **by place** (the nearest sun point within 60 m), because only the recorded areas use the same numbers for their stretches in both.

## 2. "Síterepeim"

- **Where:** a button above the list of ski days, once somebody has a day in a named ski area.
- **What happens:** the window closes, the map flies out until all their areas fit, and steps back. The areas light up one after another, oldest first: a dot with the number of days, and the name. With "reduce motion" all are there at once.
- **The card:** `7 síterep · 23 nap · 612 km`, under it the list (name, days, km), the most days first. A tap on a row flies there. Closing the card gives the map back as it was.
- **What counts:** all of the person's days, also the ones waiting for tonight and the ones they hid. A day without a named area counts in days and km, not in areas. An area's dot stands in the middle of the days skied there.
- **The picture:** `Kép megosztása` makes a 1080x1350 picture on the phone: the map with the dots, `A síterepeim`, the three totals, the names (twelve places; with more areas the last one says `és még {n}`), `siterkep.hu` and the map's credits. **No dates and no tracks.** It goes to the phone's share window, or is saved as a file where there is none. Nothing is sent to a server.

## 3. A page for every recorded ski area

```
 Hochkar                                      ×
 A 26 jelölt pályából 17 pályáról van felvétel
 114 felvétel · legutóbb 2026/27 telén
 11 pálya nem meredekebb a kitáblázottnál
 2 pályának van meredekebb szakasza
 4 pályáról még kevés a felvétel
 Mind   Kék   Piros   Fekete
 ● 3 · Skiweg Luderweg   átlag 11% · legfeljebb 20%    ›
 ● Standardabfahrt       átlag 25% · legfeljebb 47%    ›
   1 szakasza meredekebb a kitáblázottnál
 [ Megosztás ]   [ Síelős nap hozzáadása ]
```

- **Official and measured side by side,** one row per marked run: the marked colour, the average, the steepest part, and on how many of its sections the slope is steeper than marked. Gentlest first. A tap flies there and opens the card of the steepest section, where the details are.
- **At the top:** how many of the marked runs have a recording, how many recordings there are and from which winter the last one is. This is where one sees what is still missing. A run known from one recording or few descents has `≈` and says so. **As on the slope cards, nothing is judged on few recordings:** found while building, 528 of the 606 sections "steeper than marked" on the live map are of that kind, so such runs count as `még kevés a felvétel`, not as steeper.
- **How to get there:** pick a ski area in the search, and the line under the search field says `Hochkar · 17 mért pálya ›` until the map leaves the area; a tap opens the page. It also opens from a row of "Síterepeim", and by its own address, `siterkep.hu/?terep=hochkar`, which `Megosztás` shares.
- **Numbers:** the nightly map build writes them in one small file, from the same sections the map shows. A run belongs to its smallest ski area, as everywhere in the build (so Ski amadé shows as Flachau, Wagrain, Planai and the others). Nothing is worked out on the phone. Until the first build after the merge the pages are simply not offered.
- No ranking of ski areas against each other, no blame: "steeper than marked" is said of a section, with the same words as on the slope card.

## 4. The film

One film, about 42 seconds, both shapes, in the look and sound that are done. It replaces the draft of 24 December.

| s | Line | Picture |
|---|---|---|
| 0–8 | Kéknek jelölik. Itt mégis piros. / 16 felvett lesiklás mutatja | as in the draft, shorter |
| 8–14 | Hol süt a nap? | the sun moves over the slopes from morning to afternoon |
| 14–19 | Inkább napos úton? | the switch; the way changes; the app's own percentage and minutes |
| 19–26 | Találkozzunk itt! | the meeting point is set, two friends glide in, "Mindenki ott lesz kb. … perc múlva" |
| 26–31 | A te síterepeid | the areas light up |
| 31–35 | names of recorded ski areas roll by / Sok pályáról csak egy felvételünk van | the map with single recordings; the beat is quiet |
| 35–39 | Ilyen meredek volt a napod. Add hozzá a tiédet! | the day draws itself; the button |
| 39–42 | siterkep.hu | the end, with `ETH Zürich` and, if a forecast shows, `Open-Meteo` added to the credits |

- The scene "Csak kék pályán a völgybe?" makes room.
- The scene with the names of recorded areas can show a page of a ski area for a moment.
- All rules of truth from `2026-12-24-ux-review-changes-design.md`, part E, hold. The friends have made-up names on a test server. The ski areas are the owner's own days, on a test server, from files the owner gives; without them this scene shows the owner's one day or is left out.
- The number of ski areas is only said after counting without overlaps (the list has 56 entries, among them Ski amadé and its parts).
- The sunny way in the film is a real case. Found so far: near Nassfeld on a late December day at 12:00, 97 % in the sun for two minutes more. (The Kaprun case named here before was mostly a lift ride and a walk.)
- **Not posted before** the new privacy notice is on the site.

## Constraints

Phones first (375 px), touch targets 44 px, words in Hungarian and English, colours from the tokens, no new dependency in `frontend/`, "reduce motion" respected, no change in the picture of the map for anybody who does not use the two things. Test first; the browser smoke test gets a step for each.

## Left to the builder

How much more the shade counts (to be set by measuring, so that the two limits above are met), the look of the dots, where the code lives.

## Order

1. The switch. 2. The pages. 3. Síterepeim. All in one pull request; the owner tries them on a phone and merges. 4. The film from the live site.
