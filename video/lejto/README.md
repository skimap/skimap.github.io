# The third cut: "A lejtő" (the slope)

One long film (2 min 15 s, 1080x1920) for people who have never seen the app. The owner approved its storyboard on 24 December, without the drawn hand: a button goes down by itself. Scenes 1 to 4 are approved, music included. **Scenes 5 to 10 are made and wait for the owner's word.** When the film is approved it takes the place of the second cut (`../SPEC.md`), and the lower shape is made too.

**One idea leads it.** The line of a slope opens, and the app is inside; it closes, and is a slope again. There are no other changes between scenes, but one: where the signal is lost, the picture closes into the four bars of a phone's signal.

| Storyboard s | Words | Picture | True because |
|---|---|---|---|
| 0–6 | Kék pálya. Könnyű. / Aztán hirtelen nem. | drawn: a skier on 18 %, then on 34 % | the angle is the true one of 34 %, the average of the opening case (`../FACTS.md`); the line turns red where the app does, at 25 % |
| 6–8.6 | Ez a térkép előre szól. | take `dive`, the real map at that place | marked blue, red on the map |
| 8.6–11.3 | Három szín. Kék: lankás, piros: meredek, fekete: nagyon meredek | drawn: 15, 32 and 52 % | blue to 25 %, red to 40 %, black above (`frontend/src/legend.ts`) |
| 11.3–18.6 | Így van színezve minden. / Koppints egy szakaszra. / 34 % meredek itt, átlagosan. Kéknek jelölik. | `dive`: the whole ski area, down to the section, a tap | the app's own card, in the picture at the same time |
| 18.6–27.2 | Honnan tudja? / Síelők telefonja felvette az útjukat. / Ezekből lett a térkép. | drawn: a phone leaves a line, sixteen lines become the map; then the real map | recorded ski runs are the source of the map; the drawn lines are nobody's recording |
| 27.2–37.5 | Gyerekkel mennél le? A leggyorsabb út itt fekete. / Kérj csak kék utat. / Végig kéken. 3 perccel hosszabb, és sehol sem meredekebb 22 %-nál. | `route`: Leggyorsabb, then Kékig | the app's own numbers, shown below: 11 minutes and 41 %, 14 minutes and 22 % |

Scenes 5 to 10 (`film2.js`) are written in the film's own seconds, by bars of the music:

| Film s | Words | Picture | True because |
|---|---|---|---|
| 38–46 | Hol süt a nap? / Kék: még árnyékban. / Sárga: itt már süt. Nassfeld, a december 26-i előrejelzéssel. | drawn: the sun comes over a slope; take `sun`, 8:00 to noon | the app's own colours; the real forecast for that day, fetched on 24 December: 3 °C, 12 % cloud, in the picture |
| 46–52 | Kérj odáig napos utat. / ≈80 % napon, és csak 1 perccel hosszabb. | `sunny` | the app's own line, in the picture: "≈80% napon · 1 perccel hosszabb · becslés" (13 and 14 minutes) |
| 52–57 | Indulsz? Egy gomb. / Megmondja, merre tovább. Lent látod, mi jön, és mennyi van hátra. | `ride`: "Indítás", then a time-lapse on the same way as in scene 4 | the app's own bar; the place is given by `shots.mjs`, it is nobody's position |
| 57–68 | Nincs térerő? / Mentsd el előre. / Utána internet nélkül is megy. | `offline`: saved, then the network of the filming browser is switched off and the map is moved | what is on the screen comes from the saved area; the app says "Offline · mentett térkép" |
| 68–79 | Hol lehet Peti? A nevek kitaláltak. / Koppints: itt találkozunk. / Mindenki látja, mikor értek oda. | `friends`, on a server on this machine | made-up names and places |
| 79–81 | Ha bezárod, nem követ. Csak nyitott appból küldi a helyedet. | drawn: the app closes, and the dot over the skier goes out | posting stops while the page is hidden (`useLive.ts`); a web page has no location in the background |
| 81–92 | A Hochkaron 26 jelölt pálya van. / 17-ről már van felvétel. / 9 még hiányzik. / Ehhez te kellesz. | `resort`, then 26 drawn slopes | "A 26 jelölt pályából 17 pályáról van felvétel", in the picture; which of the drawn ones are missing means nothing |
| 92–108 | 1. Töltsd le a síelésed. GPX fájlként, abból az appból, ami felvette. / 2. Válaszd ki a fájlt. siterkep.hu, Új nap. Belépés is kell hozzá. / 3. Nézd meg, és tedd fel. / Ennyi volt. Az esti frissítés után a térképen van, név és dátum nélkül. | drawn: the line of the day becomes a file; `add`, the owner's own day, with their yes | the app's own words; no app is named, on the owner's wish; "dátum, pontos idő, név és fiók nélkül" is in the privacy page |
| 108–114 | A te síterepeid egy térképen. | `areas`, the owner's own days, with their yes | names and totals only |
| 114–127 | Ha szeretnéd, app is lehet. / iPhone-on: Megosztás, Főképernyőhöz adás, Hozzáadás. / Androidon: Menü, Offline térképek, és lent a gomb. | drawn: the two signs of the iPhone's menu; `install` | the words of `offline.iosHint` and `offline.install`. The button is the app's own; it is there only in browsers that offer to install (Chrome does), and the filming browser's offer is given by `shots.mjs` |
| 127–135 | siterkep.hu. Ingyenes. Telepíteni nem muszáj. / Keresd meg a síterepedet, és tedd fel az első napod. | drawn | |

**The sun scenes have a date.** Under clouds the app says so and does not plan by the sun, so they are filmed for a day with sun in the real forecast. Film them again near the day of posting, and read the numbers again.

Drawn things never look like the app, and nothing is drawn on the app's picture but a light on the black stretch.

**The skier** leans with the slope, never back: on steeper snow lower, square to the slope, hands forward (the owner, 24 December).

**The music** (`score.py`) is one tune of our own, played by a few recorded instruments (VSCO 2 Community Edition, CC0): harp and violins have the tune, a marimba moves under it, low strings push on softly. The tune comes in when the map opens, the harp has it alone at "Honnan tudja?", and it waits for the tap on "Kékig". It breaks off with the signal, stops for the nine missing slopes, and comes back whole for "Töltsd le a síelésed". A bar is 2.7 s, and the scenes change on the bars (`BARS` in `film.js`). What the owner refused on 24 December: computed strings without a steady beat; mallets; and an orchestra with big drums, cymbals, horn and rushing strings ("overexaggerated"). Keep it calm.

## Making it again

```
node video/film.mjs --shot dive --size 1620x2880 --keep      # the same for ride, offline, install
node video/film.mjs --shot route --size 1620x3240 --keep     # the same for sun, sunny; resort: 1620x4050
node video/film.mjs --shot friends --size 1620x2880 --keep --site http://localhost:5199
node video/film.mjs --shot add --size 1620x2880 --keep --site http://localhost:5199 --token T --gpx FILE
node video/film.mjs --shot areas --size 1620x2880 --keep --site http://localhost:5199 --token T
node video/prepare.mjs          # once: it fetches GSAP
node video/lejto/prepare.mjs    # needs python3 with numpy; two minutes
```

`friends`, `add` and `areas` need `local_servers.py`: for `add` with an empty account, for `areas` started with the owner's files.

Then HyperFrames 0.10.68 in `video/lejto/` with `HYPERFRAMES_NO_TELEMETRY=1`: `check`, `render --quality delivery --output ../renders/lejto.mp4`.
