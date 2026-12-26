# The third cut: "A lejtő" (the slope)

One long film (2 min 47 s, 1080x1920) for people who have never seen the app. The owner approved its storyboard on 24 December, without the drawn hand: a button goes down by itself. Scenes 1 to 4 are approved, music included. When the film is approved it takes the place of the second cut (`../SPEC.md`), and the lower shape is made too.

**One idea leads it.** The line of a slope opens, and the app is inside; it closes, and is a slope again. There are no other changes between scenes, but one: where the signal is lost, the picture closes into the four bars of a phone's signal.

Scenes 1 to 4 (`film.js`) are written in the storyboard's seconds, and `BARS` sets them on the bars of the music; scenes 5 to 10 and the search by town (`film2.js`) are written in bars, `B(k)`. The table gives the film's own seconds.

| Film s | Words | Picture | True because |
|---|---|---|---|
| 0–6 | Kék pálya. Könnyű. / Aztán hirtelen meredek. | drawn: a skier on 18 %, then on 34 % | the angle is the true one of 34 %, the average of the opening case (`../FACTS.md`); the line turns red where the app does, at 25 % |
| 6–9 | Ez a térkép előre mutatja. | take `dive`, the real map at that place | marked blue, red on the map |
| 9–14 | A szín itt a meredekség. Kék 25 %-ig, Piros 25–40 %, Fekete 40 % felett | drawn: 15, 32 and 52 % | blue to 25 %, red to 40 %, black above (`frontend/src/legend.ts`) |
| 14–25 | Így színezi a pályákat. / Koppints egy szakaszra. / 34 % az átlag ezen a szakaszon. A pályát kéknek jelölik. | `dive`: the whole ski area, down to the section, a tap | the app's own card, in the picture at the same time |
| 25–33 | Honnan tudja? / Síelők rögzítették az útjukat. / Ezekből lett a térkép. | drawn: a phone leaves a line, sixteen lines become the map; then the real map | recorded ski runs are the source of the map; the drawn lines are nobody's recording |
| 33–44 | Nem tudod a síterep nevét? / Írj be egy közeli települést. / Megvan: Síaréna Vibe Park. | `town`: "Eplény" typed, the ski area chosen, the map flies there | the app's own list: "Eplény" stands under the name |
| 44–57 | Gyerekkel mennél le? A leggyorsabb úton van fekete rész. / Kérj csak kék utat. / Végig kéken. 3 perccel hosszabb, és sehol sem meredekebb 22 %-nál. | `route`: Leggyorsabb, then Kékig | the app's own numbers, shown below: 11 minutes and 41 %, 14 minutes and 22 % |
| 57–68 | Hol süt a nap? / Kék: még árnyékban. / Sárga: itt már süt. Itt a szín a napsütés, előrejelzésből. | drawn: the sun comes over a slope; take `sun`, 8:00 to 11:00 | the app's own colours; the real forecast for 26 December, in the picture |
| 68–73 | Kérj odáig napos utat. / Másik pálya, ugyanoda. | `sunny`: the same top and bottom, two runs side by side | the app's own line, in the picture: "≈95% napon ≈30% helyett · 1 perccel hosszabb · becslés" |
| 73–79 | Gyorsabb, de árnyékosabb. / Ez napos, csak 1 perccel több. | drawn: both runs, one skier on each. The colours along them are those that the app's code finds piece by piece for 11:00, and the skiers keep to the app's times | Nazionale Bassa 30 %, 238 s; Tublat 95 %, 289 s (`frontend/src/sun/routeSun.ts` with the live data of 26 December). Drawn as straight lines; the shares are called estimates |
| 79–84 | Indulsz? Egy gomb. / Megmondja, merre tovább. | `ride`: "Indítás", then a time-lapse on the same way as the blue one before | the app's own bar; the place is given by `shots.mjs`, it is nobody's position |
| 84–95 | Nincs térerő? / Mentsd el előre. / Utána internet nélkül is megy. | `offline`: saved, then the network of the filming browser is switched off and the map is moved | what is on the screen comes from the saved area; the app says "Offline · mentett térkép" |
| 95–106 | Hol lehet Peti? / Koppints: itt találkozunk. / A barátaid látják, mikor érsz oda. All the while: A nevek és a helyek kitaláltak. | `friends`, on a server on this machine | made-up names and places |
| 106–108 | Csak nyitva küldi a helyed. | drawn: the app closes, and the dot over the skier goes out | posting stops while the page is hidden (`useLive.ts`); a web page has no location in the background |
| 108–119 | Hochkaron 25 pálya van. / 17-ről már van adat. / 8-ról még nincs. / Ehhez te kellesz. | `resort`, then 25 drawn slopes | "A 25 jelölt pályából 17 pályáról van felvétel", in the picture; which of the drawn ones are missing means nothing |
| 119–138 | 1. Töltsd le a síelésed. GPX-fájlként, a sportappodból. / 2. Válaszd ki a fájlt. siterkep.hu, Új nap. Be kell lépned. / 3. Nézd meg, és tedd fel. / Este kerül a térképre. Név és dátum nélkül. | drawn: the line of the day becomes a file; `add`, the owner's own day, with their yes | the app's own words; no app is named, on the owner's wish; "dátum, pontos idő, név és fiók nélkül" is in the privacy page |
| 138–143 | A te síterepeid egy térképen. Ezt csak te látod. | `areas`, the owner's own days, with their yes | names and totals only |
| 143–157 | Kiteheted a főképernyődre. / iPhone-on, Safariban: Megosztás, Főképernyőhöz adás, Hozzáadás. / Androidon, Chrome-ban: Menü, Offline térképek, és lent a gomb. | drawn: the two signs of the iPhone's menu; `install` | the words of `offline.iosHint` and `offline.install`. The button is the app's own; it is there only in browsers that offer to install (Chrome does), and the filming browser's offer is given by `shots.mjs` |
| 157–167 | siterkep.hu. Síelők rajzolják, síelőknek. / Keresd meg a síterepedet, és tedd fel egy síelős napodat! | drawn | the slopes in colour come from the ski days people added |

**Reading time** (the owner, 26 December: long enough to read, and not to be misread). A line needs 0.7 s and one second more for every 15 letters, never less than 2 s. Where a scene is too short for its words, it gets a bar more; the music then needs that bar too. "Adat" for what people recorded: "felvétel" sounds like a video, and the owner did not like "nyomvonal". No disclaimer on the last card (the owner, 26 December); it stands in the post (`../POST.md`). A colour that does not mean steepness says so.

**Touch marks.** Wherever the app is touched, a small, soft dot comes down on the place and one faint ring goes out (the owner: "more subtle"). Place and moment are those of the takes: `prepare.mjs` writes them to `assets/made/touches.js`.

**The sun scenes have a date.** Under clouds the app says so and does not plan by the sun, so they are filmed for a day with sun in the real forecast. Film them again near the day of posting, and read the numbers again: the fastest way changes as people add ski days, so `sunny` may need two other points.

**It runs in a loop.** The last slope is the first one: words, skier, music and grooves run over the end into the beginning without a cut (the owner said yes to it on 24 December). A player that does not loop ends on "Kék pálya. Könnyű.", two seconds after the address.

**`kit.js`** has what both halves of the film use: the windows, the sweeping slope, words, cameras and touch marks.

Drawn things never look like the app, and nothing is drawn on the app's picture but a light: the lines the words speak of stay clear, the rest fades (`light` in `kit.js`, in the app's own pixels), and the camera goes closer where the text is small.

**The app stands on a rounded card** with a shadow, 36 px from the sides (`.win`, `.fit`). **The drawn slopes have depth:** two rows of far, pale mountains, a shadow under the skier, and the tracks of the skis (`ridges`, `rider`). All three on the owner's yes of 26 December.

**The address** stands small at the top from the first second, and goes when the last card says it large (`#brand`). The lines under the headings are 51 px, so that a phone shows them well. The owner's yes to both on 26 December.

**The skier** leans with the slope, never back: on steeper snow lower, square to the slope, hands forward (the owner, 24 December).

**The music** (`score.py`) is one tune of our own, played by a few recorded instruments (VSCO 2 Community Edition, CC0): harp and violins have the tune, a marimba moves under it, low strings push on softly. The tune comes in when the map opens, the harp has it alone at "Honnan tudja?", and it waits for the tap on "Kékig". It breaks off with the signal, stops for the eight missing slopes, and comes back whole for "Töltsd le a síelésed". A bar is 2.7 s, and the scenes change on the bars (`BARS` in `film.js`). What the owner refused on 24 December: computed strings without a steady beat; mallets; and an orchestra with big drums, cymbals, horn and rushing strings ("overexaggerated"). Keep it calm.

## Making it again

```
node video/film.mjs --shot town --size 1080x1920 --keep      # the same for ride, offline, install
node video/film.mjs --shot dive --size 1188x2112 --keep      # the camera goes a little closer here, and on `route`
node video/film.mjs --shot route --size 1620x3240 --keep
node video/film.mjs --shot sun --size 1080x2160 --keep       # the same for sunny
node video/film.mjs --shot resort --size 1080x2700 --keep
node video/film.mjs --shot friends --size 1080x1920 --keep --site http://localhost:5199
node video/film.mjs --shot add --size 1080x1920 --keep --site http://localhost:5199 --token T --gpx FILE
node video/film.mjs --shot areas --size 1080x1920 --keep --site http://localhost:5199 --token T
node video/prepare.mjs          # once: it fetches GSAP
node video/lejto/prepare.mjs    # needs python3 with numpy; two minutes; or name the clips: sun sunny sound
```

`friends`, `add` and `areas` need `local_servers.py`: for `add` with an empty account, for `areas` started with the owner's files.

Then HyperFrames 0.10.68 in `video/lejto/` with `HYPERFRAMES_NO_TELEMETRY=1`: `check`, `render --quality delivery --output ../renders/lejto.mp4`.
