# The third cut: "A lejtő" (the slope)

One long film (2 min 47 s, 1080x1920) for people who have never seen the app. The owner said yes to its storyboard on 24 December and to the new order on 26 December: one ski day, from what is missing to the upload that fills a gap. When the film is approved it takes the place of the second cut (`../SPEC.md`), and the lower shape is made too.

**One idea leads it.** The line of a slope opens, and the app is inside; it closes, and is a slope again. There are few other changes between scenes: the recorded runs lie where the map then opens, and the picture closes into the icon on a phone, whose tiles grow into the bars of the signal.

Scenes 1 to 3 and the way with a child (`film.js`) are written in the first storyboard's seconds, and `BARS` sets them on the bars of the music; the others (`film2.js`) are written in bars, `B(k)`. The table gives the film's own seconds.

| Film s | Words | Picture | True because |
|---|---|---|---|
| 0–6 | Kék pálya. Könnyű. / Aztán hirtelen meredek. | drawn: a skier on 18 %, then on 35 % | the angle is the true one of 35 %, the average of the opening case (`../FACTS.md`); the line turns red where the app does, at 25 % |
| 6–9 | Ez a térkép előre mutatja. | take `dive`, the real map at that place | marked blue, red on the map |
| 9–14 | A szín itt a meredekség. Kék 25 %-ig, Piros 25–40 %, Fekete 40 % felett | drawn: 15, 32 and 52 % | blue to 25 %, red to 40 %, black above (`frontend/src/legend.ts`) |
| 14–22 | Koppints egy szakaszra. / 35 % az átlag ezen a szakaszon. A pályát kéknek jelölik. | `dive`: the whole ski area, down to the section, a tap | the app's own card, in the picture at the same time |
| 22–36 | Honnan tudja? / 4 900+ lesiklás. Mindet síelők rögzítették. / Ebből lett a térkép. | drawn: a phone leaves a line; it becomes the first of the real recorded runs of Kaprun (`runs.mjs`), and the map opens over them | the number is that of all recorded runs on the map, rounded down, because it changes every night (`COUNT` in `film.js`, `../FACTS.md`); the lines are the live map's own |
| 36–49 | Hochkaron 25 pálya van. / 17-ről már van adat. / 8-ról még nincs. / Ehhez te kellesz. | `resort`, then 25 drawn slopes; a skier sets off on one of the missing ones | "A 25 jelölt pályából 17 pályáról van felvétel", in the picture; which of the drawn ones are missing means nothing |
| 49–60 | Előző este. Nem tudod a síterep nevét? / Írj be egy közeli települést. / Megvan: Síaréna Vibe Park. | `town`: "Eplény" typed, the ski area chosen, the map flies there | the app's own list: "Eplény" stands under the name |
| 60–71 | 3 000+ síterepnek van saját oldala. / Ötnapos előrejelzés. Hőmérséklet és friss hó. / Mi van nyitva? Liftek és pályák, ahol a síterep közli. | `page`: the name of the ski area is touched, its page opens, then the list of lifts | `areas.json` has over 3 000 ski areas with a page; the weather and the count of open lifts are the live ones of the evening of filming, with the time of the last report beside them, so the scene stands in the evening |
| 71–77 | Kiteheted a főképernyődre. A menüben: Offline térképek. | drawn: the picture closes into the icon on a phone | the sheet "Offline térképek" has the way to do it. It comes before the saved map on purpose: on an iPhone the app on the home screen does not see what was saved in Safari |
| 77–87 | Nem lesz térerő? / Mentsd el előre. / Utána internet nélkül is megy. | `offline`: saved, then the network of the filming browser is switched off and the map is moved | what is on the screen comes from the saved area; the app says "Offline · mentett térkép" |
| 87–101 | Reggel. Gyerekkel mennél le? A leggyorsabb úton van fekete rész. / Kérj csak kék utat. / Végig kéken. 5 perccel hosszabb, és sehol sem meredekebb 22 %-nál. | `route`: Leggyorsabb, then Kékig | the app's own numbers, shown below: 9 minutes and 41 %, 14 minutes and 22 % |
| 101–106 | Indulsz? Egy gomb. / Megmondja, merre tovább. | `ride`: "Indítás", then a time-lapse on the same blue way | the app's own bar; the place is given by `shots.mjs`, it is nobody's position |
| 106–117 | Délelőtt. Hol süt a nap? / Kék: még árnyékban. / Sárga: itt már süt. Itt a szín a napsütés, előrejelzésből. | drawn: the sun comes over a slope; take `sun`, 8:00 to 11:00 | the app's own colours; the real forecast for 26 December, in the picture |
| 117–122 | Válaszd a naposat. / Másik pálya, ugyanoda. | `sunny`: the same top and bottom, two runs side by side | the app offers both ways, and says in the picture how much of each is in the sun: 30 % and 90 %, 4 minutes each |
| 122–133 | Délután. Hol lehet Peti? / Koppints: itt találkozunk. / A barátaid látják, mikor érsz oda. All the while: A nevek és a helyek kitaláltak. | `friends`, on a server on this machine | made-up names and places |
| 133–136 | Csak megnyitva küldi a helyed. | drawn: the app closes, and the dot over the skier goes out | posting stops while the page is hidden (`useLive.ts`); a web page has no location in the background |
| 136–152 | Este. 1. Töltsd le a síelésed. GPX vagy FIT, a sportappodból. / 2. Válaszd ki a fájlt. siterkep.hu, Új nap. Be kell lépned. / 3. Nézd meg, és tedd fel. Név és dátum nélkül kerül fel. | drawn: the line of the day becomes a file; `add`, the owner's own day, with their yes | the app's own words; no app is named, on the owner's wish; "dátum, pontos idő, név és fiók nélkül" is in the privacy page |
| 152–158 | Másnap már rajta van. Egy pályával kevesebb hiányzik. | drawn: the 25 slopes again, one of the missing ones is skied and gets its colours | the map is made again every night; the slope and its colours are an example |
| 158–167 | siterkep.hu. Ingyenes. Síelők rajzolják, síelőknek. / Keresd meg a síterepedet, és tedd fel egy síelős napodat! | drawn | the slopes in colour come from the ski days people added |

**The day in the middle** (from 46 s to 155 s) has a small word for the time over the headings (`.when`), a light of its own behind everything (`.sky`), and the line of the day at the top, which grows until it becomes the GPX file (`dayline` in `film2.js`).

**Reading time** (the owner, 26 December: long enough to read, and not to be misread). A line needs 0.7 s and one second more for every 15 letters, never less than 2 s. Where a scene is too short for its words, it gets a bar more; the music then needs that bar too. "Adat" for what people recorded: "felvétel" sounds like a video, and the owner did not like "nyomvonal". No disclaimer on the last card (the owner, 26 December); it stands in the post (`../POST.md`). A colour that does not mean steepness says so.

**Touch marks.** Wherever the app is touched, a small, soft dot comes down on the place and one faint ring goes out (the owner: "more subtle"). Place and moment are those of the takes: `prepare.mjs` writes them to `assets/made/touches.js`.

**What is closed is drawn faintly** on the day of the report, from 9:00 on. Only `page` is about that, so the scenes in which the colours speak are filmed with the clock on another day (`at` in `../shots.mjs`). Film `page` after 13:40, when the last report of the day is in.

**The ways are the planner's.** When it changes, `route` and `ride` may need another start: a fastest way with a black part and no lift, and a longer one on blue with next to no walking.

**The sun scenes have a date.** Under clouds the app says so and does not plan by the sun, so they are filmed for a day with sun in the real forecast. Film them again near the day of posting, and read the numbers again: the fastest way changes as people add ski days, so `sunny` may need two other points.

**It runs in a loop.** The last slope is the first one: words, skier, music and grooves run over the end into the beginning without a cut (the owner said yes to it on 24 December). A player that does not loop ends on "Kék pálya. Könnyű.", two seconds after the address.

**`kit.js`** has what both halves of the film use: the windows, the sweeping slope, words, cameras and touch marks.

Drawn things never look like the app, and nothing is drawn on the app's picture but a light: the lines the words speak of stay clear, the rest fades (`light` in `kit.js`, in the app's own pixels), and the camera goes closer where the text is small.

**The app stands on a rounded card** with a shadow, 36 px from the sides (`.win`, `.fit`). **The drawn slopes have depth:** two rows of far, pale mountains, a shadow under the skier, and the tracks of the skis (`ridges`, `rider`). All three on the owner's yes of 26 December.

**The address** stands small at the top from the first second, and goes when the last card says it large (`#brand`). The lines under the headings are 51 px, so that a phone shows them well. The owner's yes to both on 26 December.

**The skier** never moves back up the slope: where the picture needs them further left, the slope goes by under them, and faster (the owner saw a skier snap back, 26 December). They lean with the slope, never back: on steeper snow lower, square to the slope, hands forward (the owner, 24 December).

**The music** (`score.py`) is one tune of our own, played by a few recorded instruments (VSCO 2 Community Edition, CC0): harp and violins have the tune, a marimba moves under it, low strings push on softly. The tune comes in when the map opens, the harp has it alone at "Honnan tudja?", and it waits for the tap on "Kékig". It breaks off with the signal, stops for the eight missing slopes, and comes back whole for "Töltsd le a síelésed". A bar is 2.7 s, and the scenes change on the bars (`BARS` in `film.js`). When scenes move, `ORDER` in `score.py` moves their bars of the tune with them. What the owner refused on 24 December: computed strings without a steady beat; mallets; and an orchestra with big drums, cymbals, horn and rushing strings ("overexaggerated"). Keep it calm.

## Two shorter films

The owner said yes to their storyboards on 26 December. They are cut from the long film, which stays as it is: `cut.js` moves its timeline to the bars that a film uses and plays new scenes between them. Which bars, the new scenes, and what the long film's scenes do otherwise there: `uploads.js` and `features.js`; the new words and windows: `uploads.html` and `features.html`. A change to the long film's scenes changes them too.

| Film | Its own scenes | True because |
|---|---|---|
| `uploads`, 1 min 16 s: asks for a ski day | 0–8 s: Rögzíted a síelésed? Telefonnal vagy órával. / Rajzolj vele sítérképet! | drawn; the lines of three skiers become three of the real recorded runs |
| | 17–22 s: Látszik rajta, milyen meredek. A szín a meredekség. | take `dive`, without the tap |
| | 52–57 s: Név és dátum nélkül. A nap eleje és vége lemarad, kivéve liftnél vagy pályán. (The picture says 300 m.) | `TRIM_M` and the rule for the ends in `day/clean.py`; the privacy page |
| | 57–62 s: Még rövidebben: Megosztás. Egyszer kell beállítani. | a drawn phone, and no app is named. It worked on the owner's iPhone (26 December); Android's Share menu has not been tried on a phone |
| `features`, 1 min 56 s: one ski day, asks people to look up their ski area | 33–38 s: Küldd el a többieknek. Egy link, a síterep képével. | the live picture and title of `siterkep.hu/t/siarena-vibe-park` |
| | 84–95 s: Hol ebédelünk? / Hütték, bárok, WC-k. / Koppints, és mutatja az utat. | take `huts` at Hochkar: a hut, the bar and the toilets are in the picture, then the way from a made-up place. The app says that it does not know what is open, and the film promises nothing on that |

## Making it again

```
node video/film.mjs --shot town --size 1080x1920 --keep      # the same for ride, offline
node video/film.mjs --shot dive --size 1188x2112 --keep      # the camera goes a little closer here, and on `route`
node video/film.mjs --shot route --size 1620x3240 --keep
node video/film.mjs --shot sun --size 1080x2160 --keep       # the same for sunny
node video/film.mjs --shot resort --size 1080x3600 --keep
node video/film.mjs --shot page --size 1080x2700 --keep
node video/film.mjs --shot huts --size 1080x2160 --keep      # for the short film `features`
node video/film.mjs --shot friends --size 1080x1920 --keep --site http://localhost:5199
node video/film.mjs --shot add --size 1080x1920 --keep --site http://localhost:5199 --token T --gpx FILE
node video/prepare.mjs          # once: it fetches GSAP
node video/lejto/prepare.mjs    # needs python3 with numpy; two minutes; or name the clips: sun sunny runs sound
```

`friends` and `add` need `local_servers.py`, `add` with an empty account.

Then HyperFrames 0.10.68 in `video/lejto/` with `HYPERFRAMES_NO_TELEMETRY=1`: `check`, `render --quality delivery --output ../renders/lejto.mp4`.

A shorter film: `node video/lejto/cut.mjs uploads` (or `features`) makes its page and its music in `video/renders/uploads/`; `check` and `render` run there.
