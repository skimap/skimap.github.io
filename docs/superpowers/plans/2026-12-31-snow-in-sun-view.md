# Snow In The Sun View: Implementation Plan

**Spec:** [2026-12-31-snow-in-sun-view-design.md](../specs/2026-12-31-snow-in-sun-view-design.md). The server is updated before the site; an older server gives the older sentences.

1. **Server.** `snowweather.py` asks for four days (local "today" can begin before midnight GMT). `snow.py` gets `snow_hours`; `server.py` answers it for `hours=1`. Tests: the hours and their start, an hour without weather, no weather at all.
2. **Client.** `snow/snow.ts`: `snowHours` (kept half an hour; three hours without signal) and `pointAt`. Tests: one question, the borders of the hours, an older server.
3. **Tile.** `SnowTile.tsx`: `WithOwnWeather` on both lines from the weather; `SnowEstimate` without the question. The toast comes from `SkiMap.tsx`.
4. **Sun card.** `SunSheet.tsx` asks for the tapped run and reads the hour of the slider; `hints.ts` takes `model` and then says only the light. Tests: follows the slider, falls back.
5. **The same slope.** The layers that a tap asks (`segments-hit`, `eu-runs-hit`, `eu-covered-hit`) are there in the Sun view too; `runUnder` picks the run's own slope; `snow/useSunSnow.ts` makes the same `SnowPlace` of it as the slope's card. In the current hour `SunSheet.tsx` shows `SnowTile`. Tests: the place for a section, a covered run and an official run; the current hour against another one.
6. **Three hours.** `snow.thanks` names them and the time. The card over the time panel is a little taller, so that Yes and No are in sight.
7. **Browser test.** The part `snow` of `e2e/smoke.mjs` taps the check, moves through the sun view, answers there, and compares the slope that both cards ask about.
