# What the snow is like on a slope: design

**Why.** Skiers want to know what the snow is like before they ski down. The app says little about it (the sun view's hints). A tile on the slope's card now predicts it from the weather, skiers at the slope say whether that is right, and a model learns from their answers.

**What the owner approved** (plan and mockup, 2026-12-30)

- A tile on the card of every slope, under the open or closed line. It shows our prediction on a scale of five: icy, hard, perfect, heavy, slushy ("Probably hard · Estimate from the weather").
- At the slope it asks "Is that right?". Yes confirms it; no tap is no answer. No opens the scale, and the skier picks how it really is. The answer can be changed.
- When two or more skiers agree on another point within 3 hours, the headline becomes theirs, with a small line about what the weather made us expect. One person alone does not change it.
- An answer counts for 3 hours, on long runs only at about the same height. Without signal it is sent later, with its own time.
- No sign-in. The phone must be near the slope; it checks that itself and does not send its position. One answer per phone and slope, and a daily limit per internet address.
- One model for all of Europe, and a small correction per resort that counts by its number of different days, by half after 10.
- The model works from the first day: it starts from today's rules (`frontend/src/sun/hints.ts`) applied to the weather of past winters. It learns every night. A new version is used only if it does at least as well as the old one on the latest answers. Yes teaches less than a correction.
- The weather of the days before goes in: fog, clear nights, thaw, rain, fresh snow.
- The owner's page "Snow model" in Account: how often it was right, by week too; how far off it was; the corrections; what it learned; the version in use.

**Approaches**

1. *A small model in the day server, in plain Python* (chosen). The server has the database, the nightly timer and the owner's sign-in, and our own weather copy is beside it. One place computes a prediction, so the app and the learning can never disagree.
2. Predicting on the phone with weights from the server. It works offline, but the model would exist in two languages, and an answer would teach a model that may differ from the one that was shown.
3. A larger model (boosted trees) trained in GitHub Actions. It needs libraries and answers in the thousands, and cannot say in words what it learned. With a few hundred answers it would do worse.

**The model.** One hidden number runs from hard to soft; four cut points divide it into the five words (ordered logit). It is a weighted sum of what the weather was, so each weight says "harder" or "softer". The prediction is the word that the number falls into.

- The inputs are worked out for the slope's height, direction and steepness: degrees above and below zero now, thaw in the last day, frost after thaw or rain, the coldest hour of the last 18, how clear the last night was, sun on the slope in the last 3 hours (alone and with warmth), fresh snow of the last day and of the two days before it, rain of the last 6 hours, wind, fog on the day before, height, steepness, hour of the day.
- Learning is a maximum of the likelihood with a normal prior around the weights of the start, so few answers move it little. The answers of one resort on one day are not independent: together they weigh the square root of their number.
- The correction of a resort is a shift of the hidden number. Every day there weighs 1 in total, shrunk so that it counts by half after 10 days.
- A trained version waits as a candidate until 20 answers have arrived that neither version has seen. Then the better one on those answers (log loss) stays; a tie goes to the new one.
- The start model gives the rules' word in 70% of past moments and at most the one beside it in 97%. What the rules do not know starts at zero: fog on the day before, clear and cold nights, wind, height, steepness, hour. The answers will tell.
- An answer to a headline made by people teaches the model too, but it does not count in "how often it was right".

**Weather.** From our own Open-Meteo copy on the VM only (`http://127.0.0.1:8789`, `DAY_WEATHER`), never from the free service: a prediction is not worth its limits, and the site may earn money one day. The place goes in without a height, so the answer carries the height of the ground there, which is the height of the slope. No answer, or summer: 503, and the tile folds away. The live server does not change.

**What is stored:** the slope (run id and tapped point), its height, direction and steepness, the time to the minute, what the card showed, the answer, and the numbers the model saw. For a day also a keyed hash of a random text that the phone makes for each slope anew, so that a changed answer replaces the first. No account, no address, no position of the phone. The privacy notice says so in both languages.

**HTTP**

- `GET /day/snow?lat&lon[&run][&aspect][&slope]`: `{point, elev, version, people: {point, n, at} | null, last: {point, at} | null}`. `slope` in percent.
- `POST /day/snow {lat, lon, run, aspect, slope, shown, by: "model" | "people", point, ago, phone}`: 200 with the same shape. `ago` is how many seconds the answer waited, so a wrong clock on the phone does no harm. 400 for a wrong value, 410 `too_old` above 48 hours, 429 at 100 a day from one address, 503 without weather.
- `GET /day/admin/snow` for the owner.

**The phone.** With location already allowed, the card asks for the position when it opens and shows the question within 1 km of the tapped point. When the phone was never asked, one quiet button offers it. When it is refused, only the prediction shows. An answer without signal waits on the phone for up to 48 hours.

**Limits, on purpose.** Artificial snow, grooming and the shadow of other mountains are not in the weather. An official run without a known direction gets the sun of flat ground. A tap on No without a choice sends nothing. Two answers from two phones of one person count as two people.

**Older parts.** An older server answers 404: no tile and no page. The older app ignores all of this.

**Not in it:** a snow layer on the map, snow in the route planner, a forecast for tomorrow, photos, comments, answers tied to an account.
