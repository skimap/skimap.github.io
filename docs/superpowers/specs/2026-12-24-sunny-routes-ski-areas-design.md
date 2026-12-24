# Sunny routes, your ski areas, and one film with both

The owner, 24 December: "showcase of resorts that have tracks, emphasis on the sun features and the group features", then "Your ski areas and sunny routes. I like the new shots. It should be integrated into it", then "It should be more like a toggle like prefer sunny routes. Then A for the second".

## Why

The film should show skiers what the map gives them (sun, friends, their own ski areas), not only ask for recordings. The two new things are useful outside the film too, and are built and live before they are filmed.

**Goals:** a switch in the route planner that prefers sunny slopes; a view of all ski areas somebody has skied in, with a picture to share; one film of about 42 seconds.

**Non-goals:** the app choosing the destination ("Vigyél a napra!", offered and not picked); a preference for sun in the group's meeting point; seasons or rankings in the ski areas view; any change on the day server or in the nightly map build.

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

- A switch in a row of its own (en: `Prefer sunny slopes`), so it is not hidden at the end of the chips on a phone. It works together with Leggyorsabb, Kékig, Pirosig and Felvonók nélkül. Off at first; the choice is kept on the device. The row is not there where the area has no sun data.
- **The way:** time in the shade counts more than time in the sun, at the hour the skier gets there. The sunnier way is taken when it has at least 10 points more sun and is at most 10 minutes longer. A limit on steepness always holds first.
- **What it says,** under the summary, whenever the switch is on:
  - a sunnier way: `{n}% napon · {m} perccel hosszabb · becslés`
  - the same way: `{n}% napon, naposabb út most nincs · becslés`
  - thick cloud in the forecast: `Felhős idő: a nap most nem számít`
  - no sun left on the way: `Ezen az úton ma már nincs nap`
- **Sun** is what the sun view already knows: the skyline with mountains and trees, and the forecast when there is one. Stretches it knows nothing about count as neither, and are left out of the percentage. With no forecast the line ends in `becslés, előrejelzés nélkül`.
- It stays on while a route is followed and planned again on the way. A shared route link carries it (`sun=1`); older links work as before. In a group everybody uses their own switch.
- Works offline where the area is saved.
- The sun data and the planner's network are matched **by place** (the nearest sun point within 60 m), because only the recorded areas use the same numbers for their stretches in both.

## 2. "Síterepeim"

- **Where:** a button above the list of ski days, once somebody has a day in a named ski area.
- **What happens:** the window closes, the map flies out until all their areas fit, and steps back. The areas light up one after another, oldest first: a dot with the number of days, and the name. With "reduce motion" all are there at once.
- **The card:** `7 síterep · 23 nap · 612 km`, under it the list (name, days, km), the most days first. A tap on a row flies there. Closing the card gives the map back as it was.
- **What counts:** all of the person's days, also the ones waiting for tonight and the ones they hid. A day without a named area counts in days and km, not in areas. An area's dot stands in the middle of the days skied there.
- **The picture:** `Kép megosztása` makes a 1080x1350 picture on the phone: the map with the dots, `A síterepeim`, the three totals, the names (up to 12, then `és még {n}`), `siterkep.hu` and the map's credits. **No dates and no tracks.** It goes to the phone's share window, or is saved as a file where there is none. Nothing is sent to a server.

## 3. The film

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
- All rules of truth from `2026-12-24-ux-review-changes-design.md`, part E, hold. The friends have made-up names on a test server. The ski areas are the owner's own days, on a test server, from files the owner gives; without them this scene shows the owner's one day or is left out.
- The number of ski areas is only said after counting without overlaps (the list has 56 entries, among them Ski amadé and its parts).
- The sunny way in the film is a real case. Found so far: near Kaprun on a late December morning at 10:00, from 38 % to 100 % sun for about one minute more.
- **Not posted before** the new privacy notice is on the site.

## Constraints

Phones first (375 px), touch targets 44 px, words in Hungarian and English, colours from the tokens, no new dependency in `frontend/`, "reduce motion" respected, no change in the picture of the map for anybody who does not use the two things. Test first; the browser smoke test gets a step for each.

## Left to the builder

How much more the shade counts (to be set by measuring, so that the two limits above are met), the look of the dots, where the code lives.

## Order

1. The switch. 2. Síterepeim. Both in one pull request; the owner tries them on a phone and merges. 3. The film from the live site.
