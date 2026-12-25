# Handoff

Start here. Trust `git log` and the code over any text. How things came to be, with every decision and its reason up to 24 December 2026, is in [HANDOFF-history.md](HANDOFF-history.md); look a thing up there, do not read it from the top.

## Where to look

| About | File |
|---|---|
| What the project is, how to run it | [README](../README.md) |
| Update, go back, restore | [operations.md](operations.md) |
| Setting up a part from nothing | [setup-live.md](setup-live.md), [setup-day.md](setup-day.md), [setup-r2.md](setup-r2.md), [setup-backups.md](setup-backups.md) |
| What waits for the owner | [SETUP-TODO.md](SETUP-TODO.md) |
| Designs and plans, by date | `docs/superpowers/specs/`, `docs/superpowers/plans/` |
| The film | [video/lejto/README.md](../video/lejto/README.md) |
| Whose data is whose | [DATA-LICENSE.md](../DATA-LICENSE.md) |

## State on 25 December 2026

- The map engine (Blocks A to C) and the UX blocks A, B, C and the calmer map are live. The long film is approved.
- **The release review.** 122 findings were worked through on one branch: the servers, the cleaning of recordings, offline use, the route planner, sign-in, reports, groups, the studio, the build and deploy, the guides. What only the owner can do is in [SETUP-TODO.md](SETUP-TODO.md).
- Not started: UX D, tasks 3 and 4 (the background map in two files), `docs/superpowers/plans/2026-12-24-ux-d-calmer-map.md`. Task 4 at least 7 days after task 3 is live.

## Rules that are easy to break

- **Cleaning exists twice**, `day/clean.py` and `frontend/src/day/clean.ts` (and `gpx.py`, `gpx.ts`). Both must give the same result; `tests/fixtures/day/*.json` holds them together. After a change the stored days need `python -m day.reclean` on the VM, then a map build.
- **The servers first, then the site.** A new server works with the old app. `day/deploy/update.sh` takes a branch with `SKIMAP_REF`.
- A deploy runs `checks.yml` first, and stops when `LIVE_URL`, `DAY_URL` or `GOOGLE_CLIENT_ID` is empty.
- Every text of the app is in `frontend/src/i18n.tsx`, in Hungarian **and** English.
- Python packages for GitHub are pinned with hashes: change `requirements-ci.in`, then make `requirements-ci.txt` again with the command in its first lines.
- The repository is public. No recordings of the owner, no names, no secrets in it.
- `ski_renderer/target` is no longer in git: build the renderer yourself (`cargo build --release --manifest-path ski_renderer/Cargo.toml`).
- Zooms in the map style are one less than in the address bar.

## Checks

```bash
cd frontend && npm run lint && npx tsc --noEmit && npm test && npm run build
```
```bash
python3 -m pytest -q
```
```bash
cargo test --release --manifest-path ski_renderer/Cargo.toml
```

The browser test drives the real app against a small map (`docs/HANDOFF-history.md`, "Running the smoke test locally", says how to build one):

```bash
cd frontend && node e2e/smoke.mjs --site DIR
```

`--only NAME` runs one part, `--live` the two phones in a group, which starts a group server on this machine and never touches the live one. `--builds DIR` keeps the built sites, so that parts can run beside each other. Two at once need their own network namespace, and a network card in it (a `tap` will do), or the browser thinks it is offline.
