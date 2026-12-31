# The check on the snow estimate, and the snow in the sun view

**Why:** the weather line already says when its forecast came from our own server. The snow estimate always does, and should say so. And whoever looks at the sun of a slope wants to know the snow at that hour too.

## What it does

- "Estimate from the weather" on a slope's card has the same check as the weather line, and a tap gives the same explanation. When skiers' word is the headline, the check stands after "From the weather we expected", never after what skiers say.
- The card of a run in the sun view shows the estimate for the day and time of the slider: today and the two days after it.
- While the estimate is there, the older sentences about snow (`sun/hints.ts`) are left out, so the card cannot say two things. Without signal, without weather, in summer or with an older server they are back. The sentences about light stay.
- No question there: a run of the sun data has no id of an official slope, and nobody can confirm an hour to come. So the estimate there leaves out what skiers said.

## Approaches

1. **The day server answers for all hours at once (chosen).** `GET /day/snow?...&hours=1` gives one point for every hour. A drag asks nothing more, and the model stays in one place.
2. One question for every hour: simple on the server, but a drag would send many, and each step would wait.
3. The model in the app: works offline, but the mathematics and the weather of the days before would exist twice.

## Limits

- An hour is judged at its middle, so at the present moment the estimate can differ by a step from the slope's own card near a border.
- The sun data has no steepness: the model takes 25 %, its middle. The direction is one of eight. The slope's own card knows more of both for recorded sections.
- The place is the middle of the run.
