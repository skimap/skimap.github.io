# Snow Prediction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A tile on every slope card that predicts the snow, asks skiers there whether it is right, and learns from their answers.

**Architecture:** The day server predicts, stores and learns, in plain Python: `snowweather.py` asks our weather copy, `snowmodel.py` holds the inputs and the mathematics, `snow.py` the tables, the summary, the owner's view and the nightly step. The app has a client with a queue, one tile and one owner page.

**Tech Stack:** Python standard library and SQLite (day server), React and TypeScript (app).

**Spec:** [2026-12-30-snow-prediction-design.md](../specs/2026-12-30-snow-prediction-design.md)

## Global Constraints

- Points 0 to 4: icy, hard, perfect, heavy, slushy. People count for 3 hours, within 300 m of height; 2 agreeing skiers change the headline.
- Weather only from `DAY_WEATHER` (default `http://127.0.0.1:8789`); never the free service.
- No third-party Python module; the server stays under its 256 MB.
- Every app text in Hungarian and English in `frontend/src/i18n.tsx`; touch targets of at least 44 px at 375 px width.
- Nothing about the person is stored or sent: no account, address, or position of the phone.

## Review Focus

- One script sends many answers: the daily limit per address, and the square root per resort and day (tasks 1, 3).
- The weather copy is down or slow: 503 soon, no thread kept waiting for ever, the tile folds away (tasks 2, 5).
- An answer that waited offline: judged by its own time, dropped after 48 hours (tasks 3, 5).
- All answers the same, or none: training stays finite and close to the start (task 1).
- A phone's clock that is wrong: the phone says how long the answer waited, not when it was given (task 3).

### Task 1: The model

**Files:** create `day/snowmodel.py`; test `tests/test_day_snowmodel.py`.

**Produces:** `NAMES: tuple[str, ...]`; `inputs(weather, at, lat, lon, aspect, slope) -> list[float] | None`; `chances(model, x, resort=None) -> list[float]`; `predict(model, x, resort=None) -> int`; `train(answers, start) -> dict` with `answers` of `(x, point, weight, resort, day)`; `loss(model, answers) -> float`; `learned(model) -> list[(name, -1 | 0 | 1)]`. A model is `{"w", "cuts", "sd", "shifts": {resort: [shift, days]}}`.

- [ ] Tests: chances sum to 1 and move with the number; thaw, frost after rain, fog and sun on a south slope show in the inputs; training finds a planted effect of fog; no answers gives the start back; one-sided answers stay finite; a resort's shift is about half of the full one after 10 days; a hundred answers of one day count as ten
- [ ] Implement, run, commit

### Task 2: The weather and the start

**Files:** create `day/snowweather.py`, `tools/snow_start.py`, `day/snow_start.json`; tests `tests/test_day_snowweather.py`, `tests/test_snow_start.py`.

**Consumes:** `inputs`, `train`. **Produces:** `SnowWeather(url, opener, clock).at(lat, lon) -> Weather | None` with `Weather(elev, start, hours: dict[str, array])`; `rules(weather, at, …) -> int`; the start model.

- [ ] Tests: one request for two calls within an hour, a failure is not kept and gives None, at most 2 requests at once, missing values; the rules' words for a thaw, frost after thaw, powder in the cold, wet snow; the shipped start agrees with the rules on made-up days
- [ ] Implement, make the start from past winters, look at how often it agrees with the rules, commit

### Task 3: The store and the server

**Files:** create `day/snow.py`; modify `day/store.py` (tables, mixin, sweep, module text), `day/server.py` (three addresses, limiter, nightly job), `day/deploy/skimap-day.env.example`; test `tests/test_day_snow.py`.

**Produces:** `SnowMixin.add_snow(place, answer, x, ip)`, `.snow_people(run, lat, lon, elev, shown)`, `.snow_model()`, `.learn_snow()`, `.snow_view()`; the HTTP shapes of the spec.

- [ ] Tests: two agree and the headline changes, one does not, an old answer or one 400 m higher does not count; the same phone replaces its answer; the phone's hash goes after a day; limits; a too old one; candidate promoted, dropped, waiting; the owner's numbers leave out answers to people's headline; 503 without weather; 403 for others
- [ ] Implement, run, commit

### Task 4: Client and tile

**Files:** create `frontend/src/snow/snow.ts` (client, queue, distance), `frontend/src/components/SnowTile.tsx`, tests beside them; modify `SegmentSheet.tsx`, `EstimateSheet.tsx`, `SkiMap.tsx`, `i18n.tsx`, `ui/icons.tsx`.

**Produces:** `snowAt(place)`, `sendSnow(answer)`, `flushSnow()`, `<SnowTile place/>` with `place: {at, run, aspect, slope}`.

- [ ] Tests: words for model and people, Yes and No and a change of mind, the shown point cannot be picked, away or refused shows no question, an answer without signal is kept and sent later, 404 and 503 fold the tile away
- [ ] Implement, run, look at it at 375 px in both languages, commit

### Task 5: The owner's page

**Files:** create `frontend/src/components/SnowModel.tsx`, test; modify `accountStatus.ts`, `accountSections.tsx`, `AccountPages.tsx`, `day/client.ts`, `i18n.tsx`.

- [ ] Tests: the numbers, nothing yet, an older server has no row
- [ ] Implement, run, commit

### Task 6: Notice, guides, checks

**Files:** modify `frontend/public/adatvedelem/index.html`, `docs/operations.md`, `docs/setup-weather.md`.

- [ ] Texts, all checks of docs/HANDOFF.md, the app against a local day server, pull request
