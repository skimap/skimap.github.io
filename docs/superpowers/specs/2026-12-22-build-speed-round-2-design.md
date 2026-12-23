# Faster tile build, round 2

Status: ideas noted 2026-12-22 from the logs of four GitHub builds of the same commit (d154b0c). Not built. The owner
asked for ideas; the order below is the recommendation.

## Where the time goes (minutes)
| Stage | 20 Dec, by hand | 21 Dec, nightly | 22 Dec, nightly | 22 Dec, by hand |
|---|---|---|---|---|
| European sun | 24.4 | 24.3 | 22.1 | 22.4 |
| Basemap | **12.5** | 0 | 0 | **12.6** |
| Surface | 5.4 | 8.3 | 9.4 | 5.7 |
| Publish | 1.4 | 4.7 | 0.5 | 3.2 |
| Routes (tracked) | 2.1 | 2.1 | 1.6 | 1.8 |
| Whole run | 52 | 58 | 53 | 52 |

The last run also spent 1.5 on tests, 1.2 on the Europe runs, 0.6 on Europe routes and about 1.5 on everything else.

## Causes that were not known
- **The basemap is cut again when a new track touches a map square outside the old area.** Its key holds the exact set
  of squares (`footprint`, `basemap_key`), so the 90 day age limit does not help. That means 700 MB cut and uploaded.
- **Most Europe route files change for no good reason:** 2878 of 3035 one night, 2263 of 3039 another. Their times come
  from the speed model, which is fitted again on every build, so probably a new track shifts every time a little and
  every file gets a new name (confirm by comparing two files of one area). Besides the upload, phones with a saved
  area then fetch it again.
- **European sun uses its whole 20 minute budget on every build**, also on builds started by hand or from the Studio.
  2339 of 3116 areas are done, 130 to 250 more per build. It ends by itself once the rest is done or known to be
  impossible.

## Ideas, in order
| # | Idea | Saves | Effort |
|---|---|---|---|
| S1 | European sun only in the nightly run: `--eu-minutes 0` for `push` and `workflow_dispatch` | 22 min per started build | One line in `tiles.yml` |
| S2 | Basemap in parallel: start it right after `tracks`, beside the other stages (it mostly waits for the network). If it is not ready when the rest is done, publish with the old basemap and update the manifest after | up to 12 min when it is cut | Small to medium |
| S3 | Cut the basemap less often: when an area is missing, take a wider margin around it, so the next tracks nearby fit | Most of the cuts | Small; watch the 2 GB limit |
| S4 | Keep the speed model still: reuse the published one until a time would change by more than 5 % | 1 to 4 min of upload, and data on phones | Small |
| S5 | Surface only where something changed: cache each area by a hash of its points, runs, lifts, decisions, settings and code version | 5 to 9 min | Medium; the key must miss nothing |
| S6 | Do not repeat the tests on a build started by hand when the same commit already passed them | 1.5 min | Small |
| S7 | Keep the OpenSkiMap download and its result while the source is unchanged (ETag) | about 1 min | Small |

**Expected:** a build started by hand goes from about 52 minutes to about 14 with S1 to S4, and to about 7 with S5 to S7.

## Second batch (owner asked for more)
**The nightly build does not run at night.** The schedule says 02:17 UTC. The last 11 scheduled runs were created between
07:54 and 21:41 UTC, the last six between 07:54 and 08:54. GitHub starts scheduled runs when it has room. The app
promises "tonight".

| # | Idea | Gain | Effort |
|---|---|---|---|
| S8 | **Start the nightly from the VM.** The day server can already start a build (`day/builds.py`); a timer on the VM calls it at 02:17 UTC. It passes a `nightly` input, so European sun runs there (S1 looks at this input, not at the event). The GitHub schedule stays as a fallback and stops early when a build succeeded in the last 12 hours | New days are on the map by morning, about 6 hours earlier | Small |
| S9 | **Studio changes show at once.** The app reads a small public list of hidden segment ids next to the manifest and hides them on the map; the next build makes it permanent. Only segment ids, never a track or a person. Cuts and trims still wait for the build | Seconds instead of a build | Medium |
| S10 | **Skip whole stages with unchanged input.** S5's idea for every stage: a fingerprint of the input, and last build's file is reused when it matches. A build after a Studio decision then runs only surface and publish | about 5 min on top of S1 to S4 | Medium |
| S11 | **Independent stages side by side:** Europe routes and tracked routes next to each other, after the surface pool has ended | about 1 min | Small; mind the memory |
| S12 | **Finish European sun faster, once:** for a few nights, several jobs each take their own share of the open areas. Keep to 3 jobs, to be polite to the terrain servers | All areas in 1 or 2 nights instead of about 5 | Small, but only worth it now |

Not recommended: running builds on the VM (it shares the machine with the game server, and a runner of your own on a
public repository lets strangers' code run there), or paying for bigger GitHub machines (S1 to S5 gain more for free).

## Rules
- S9 needs the hidden stretches from the partial slopes plan, or a hidden segment leaves a hole until the next build.
- S2: a later basemap swap edits the live build, it is not a new one (see undo in `safety-and-freshness`).
- After S4, adding the measured climb to routing renews the route files once. That is expected.
- S5 matters more once E8 (voting) is in, because E8 makes the surface stage slower. Build S5 before E8 goes live.
- S5 safety: the nightly run on Sundays ignores the cache and compares. A difference fails loudly.
- The outputs must stay byte-identical, as in round 1 (`segments.pmtiles` is compared by its decoded tiles).
- Experiments (E0 to E13) run on the 4 test resorts only, never on the whole archive until the final score.
