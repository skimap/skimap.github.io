# Faster tile build

The owner asked for a faster build. A full local build (`tools.build_tiles --local`) took 50 min on 4 cores.
Output file times give where it goes:

| stage | time | why |
|---|---|---|
| tracks, europe | 1 min | |
| EU sun batch | 20 min | the `eu_sun_minutes` budget, spent in full while areas remain |
| surface | 15 min | 35 areas one after the other, one core |
| routes | 1.5 min | |
| sun.bin (tracked resorts) | 12 min | terrain and canopy read over the network for every resort, every build, nothing cached |
| EU route files | 1 min | |

**Goal:** an unchanged rebuild in CI and locally drops from about 50 to about 15 min, a changed one well under 30.
Every output stays byte-identical to today's for the same inputs.

## Tasks

### F1. Stage times
`build_tiles.main` prints `stage <name>: <s>s` after each stage (tracks, europe, eu sun, eu hillshade, surface,
routes, sun, eu routes, basemap, publish). A tiny helper (context manager) in build_tiles; one test that the line
is printed.

### F2. sun.bin: a per-resort cache in the bucket
As `europe_sun` does for areas: each tracked resort's encoded block is cached under `sun/v1/<key>.bin`, with
`key` a sha1 over everything the block depends on: the resort's name, point and time zone, its edges (index, run
type, coordinates) and a `SUN_VERSION` constant to bump when `build_resort`/`encode_block` change (the hard-cap
fallback is part of the cached result). A cached block is reused as-is, a miss is built and stored. `build_sun`
gets an optional `client, bucket`; without them nothing changes. sun.bin bytes are identical cached or not
(test: build twice with a fake client, second build calls `build_resort` zero times, same bytes). No pruning in
this task: the objects are small (a few hundred kB per resort); the owner can clear `sun/` by hand.

### F3. Surface areas in parallel
`build_surface` runs the per-area work (everything inside today's loop up to the wash tiles) in a
`ProcessPoolExecutor` with `jobs` workers (new parameter, default `min(4, os.cpu_count())`; `--jobs N` on
build_tiles, `1` keeps the serial path for debugging). Each worker returns its features, stats, profiles,
studio entries and status, and renders its wash tiles into its own folder. The parent consumes the results
**in area order**: it writes the features to the sink, merges each area's wash tiles into the shared folder
(the same `merge_tiles` in the same order as today), and merges the dicts. Peak memory: the largest areas hold
a few GB of grids; big areas are submitted first and the pool is at most `jobs` wide. Measure the peak
(`/usr/bin/time -v` or `resource.getrusage`) on the real 35 areas and lower the default if 4 does not fit in
the 16 GB a GitHub runner has. Test: a small synthetic build with `jobs=1` and `jobs=2` gives byte-identical
surface.pmtiles, segments.json, studio.json and run_profiles.json.

### F4. EU budgets from the command line
`--eu-minutes N` overrides both `eu_sun_minutes` and `eu_hillshade_minutes` for one run. `0` builds nothing
new but still publishes what is cached. Use it for local and smoke builds. HANDOFF gets the fast local command.

## Rulings
- Caches stay in the bucket (the CI runner keeps nothing between runs); locally the `--local` folder is the bucket.
- No new dependencies. No upload of anything from this session: local builds only.
- The surface is not cached per area in this round: it depends on points, runs, lifts and decisions, and the
  parallel run already takes most of it.

## Review focus
Byte-identical output; order of merges; memory with 4 workers; a cache key that misses nothing the block
depends on; failures in a worker reach the stage's existing `warning: surface stage failed` path.
