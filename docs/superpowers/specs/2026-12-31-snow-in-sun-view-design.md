# The check on the snow estimate, and the snow in the sun view

**Why:** the weather line already says when its forecast came from our own server. The snow estimate always does, and should say so. And whoever looks at the sun of a slope wants to know the snow at that hour too.

## What it does

- "Estimate from the weather" on a slope's card has the same check as the weather line, and a tap gives the same explanation. When skiers' word is the headline, the check stands after "From the weather we expected", never after what skiers say.
- The card of a run in the sun view shows the estimate for the day and time of the slider: today and the two days after it.
- While the estimate is there, the older sentences about snow (`sun/hints.ts`) are left out, so the card cannot say two things. Without signal, without weather, in summer or with an older server they are back. The sentences about light stay.
- It says the same as the slope's own card. The tap looks up the slope under the run (`runUnder` in `map/tapRun.ts`): its section or its official run, with the same place, direction and steepness. Where slopes meet, the run's own name decides.
- In the current hour the card holds the slope's own tile, with what skiers say and with Yes and No. An earlier or later hour has only the estimate, because nobody can confirm it.
- After an answer, both cards say that it counts for 3 hours, that it can be changed until then, and that one can answer again after that.

## Approaches

1. **The day server answers for all hours at once (chosen).** `GET /day/snow?...&hours=1` gives one point for every hour. A drag asks nothing more, and the model stays in one place.
2. One question for every hour: simple on the server, but a drag would send many, and each step would wait.
3. The model in the app: works offline, but the mathematics and the weather of the days before would exist twice.

## Limits

- An earlier or later hour is judged at its middle.
- A run where no slope is found has only the estimate: with the direction of the sun data, one of eight, and the model's middle steepness of 25 %.
- The Sun view now loads the tiles of the sections and official runs too, undrawn, to find the slope.
