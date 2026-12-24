# The third cut: "A lejtő" (the slope)

One long film of about 90 seconds for people who have never seen the app. The owner approved its storyboard on 24 December, without the drawn hand: a button goes down by itself. **Scenes 1 to 4 are made (38.4 s, 1080x1920) and are approved, music included.** Scenes 5 to 10 follow: sun, on the way, friends, what is missing, add your day, what you get and where. When the film is whole it takes the place of the second cut (`../SPEC.md`), and the lower shape is made too.

**One idea leads it.** The line of a slope opens, and the app is inside; it closes, and is a slope again. There are no other changes between scenes.

| Storyboard s | Words | Picture | True because |
|---|---|---|---|
| 0–6 | Kék pálya. Könnyű. / Aztán hirtelen nem. | drawn: a skier on 18 %, then on 34 % | the angle is the true one of 34 %, the average of the opening case (`../FACTS.md`); the line turns red where the app does, at 25 % |
| 6–8.6 | Ez a térkép előre szól. | take `dive`, the real map at that place | marked blue, red on the map |
| 8.6–11.3 | Három szín. Kék: lankás, piros: meredek, fekete: nagyon meredek | drawn: 15, 32 and 52 % | blue to 25 %, red to 40 %, black above (`frontend/src/legend.ts`) |
| 11.3–18.6 | Így van színezve minden. / Koppints egy szakaszra. / 34 % meredek itt, átlagosan. Kéknek jelölik. | `dive`: the whole ski area, down to the section, a tap | the app's own card, in the picture at the same time |
| 18.6–27.2 | Honnan tudja? / Síelők telefonja felvette az útjukat. / Ezekből lett a térkép. | drawn: a phone leaves a line, sixteen lines become the map; then the real map | recorded ski runs are the source of the map; the drawn lines are nobody's recording |
| 27.2–37.5 | Gyerekkel mennél le? A leggyorsabb út itt fekete. / Kérj csak kék utat. / Végig kéken. 3 perccel hosszabb, és sehol sem meredekebb 22 %-nál. | `route`: Leggyorsabb, then Kékig | the app's own numbers, shown below: 11 minutes and 41 %, 14 minutes and 22 % |

Drawn things never look like the app, and nothing is drawn on the app's picture but a light on the black stretch.

**The skier** leans with the slope, never back: on steeper snow lower, square to the slope, hands forward (the owner, 24 December).

**The music** (`score.py`) is one tune of our own, played by a few recorded instruments (VSCO 2 Community Edition, CC0): harp and violins have the tune, a marimba moves under it, low strings push on softly. The tune comes in when the map opens, the harp has it alone at "Honnan tudja?", and it waits for the tap on "Kékig". A bar is 2.7 s, and the scenes change on the bars (`BARS` in `film.js`). What the owner refused on 24 December: computed strings without a steady beat; mallets; and an orchestra with big drums, cymbals, horn and rushing strings ("overexaggerated"). Keep it calm.

## Making it again

```
node video/film.mjs --shot dive --size 1620x2880 --keep
node video/film.mjs --shot route --size 1620x3240 --keep
node video/prepare.mjs          # once: it fetches GSAP
node video/lejto/prepare.mjs    # needs python3 with numpy
```

Then HyperFrames 0.10.68 in `video/lejto/` with `HYPERFRAMES_NO_TELEMETRY=1`: `check`, `render --quality delivery --output ../renders/lejto-1-4.mp4`.
