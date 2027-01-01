# Handoff

Start here. Trust `git log` and the code over any text.

**This file holds only rules, commands and pointers.** Do not write progress, decisions or dates here. What is done is in `git log` and the pull requests; what is left of a plan is said at the top of that plan. When a rule, a command or a pointer changes, replace the old text.

## Where to look

| About | File |
|---|---|
| What the project is, how to run it | [README](../README.md) |
| Update, go back, restore | [operations.md](operations.md) |
| Setting up a part from nothing | [setup-live.md](setup-live.md), [setup-day.md](setup-day.md), [setup-r2.md](setup-r2.md), [setup-backups.md](setup-backups.md), [setup-weather.md](setup-weather.md) |
| What waits for the owner | [SETUP-TODO.md](SETUP-TODO.md) |
| Why something is as it is, up to 24 December 2026 | [HANDOFF-history.md](HANDOFF-history.md): search it, do not read it from the top or add to it |
| Designs and plans, by date | `docs/superpowers/specs/`, `docs/superpowers/plans/` |
| The films | [video/lejto/README.md](../video/lejto/README.md) (the one in use), [video/terkep/README.md](../video/terkep/README.md) (a draft) |
| Whose data is whose | [DATA-LICENSE.md](../DATA-LICENSE.md) |

## Rules that are easy to break

- **Cleaning exists twice**, `day/clean.py` and `frontend/src/day/clean.ts` (and `gpx.py`, `gpx.ts`). Both must give the same result; `tests/fixtures/day/*.json` holds them together. After a change the stored days need `python -m day.reclean` on the VM, then a map build. `day/slopes.bin` (lifts and slopes, for the cut at the ends) is made once a season by `python -m tools.day_slopes`.
- **The servers first, then the site.** A new server works with the old app. `day/deploy/update.sh` takes a branch with `SKIMAP_REF`.
- A deploy runs `checks.yml` first, and stops when `LIVE_URL`, `DAY_URL` or `GOOGLE_CLIENT_ID` is empty.
- Every text of the app is in `frontend/src/i18n.tsx`, in Hungarian **and** English.
- Python packages for GitHub are pinned with hashes: change `requirements-ci.in`, then make `requirements-ci.txt` again with the command in its first lines. What only the tests need goes into `requirements-tests.in`: another package in the first file makes the map build recompute everything.
- The repository is public. No recordings of the owner, no names, no secrets in it.
- `ski_renderer/target` is not in git: build the renderer yourself (`cargo build --release --manifest-path ski_renderer/Cargo.toml`).
- The live site blocks every host that its Content-Security-Policy does not name. A new one goes into Cloudflare first ([setup-r2.md](setup-r2.md), "Headers").
- Zooms in the map style are one less than in the address bar.

## Checks

```bash
cd frontend && npm run lint && npx tsc --noEmit && npm test && npm run build
```
```bash
pip install -r requirements-tests.txt  # once
python3 -m pytest -q -n auto
```
```bash
cargo test --release --manifest-path ski_renderer/Cargo.toml
```

The browser test drives the real app against a small map. [browser-test.md](browser-test.md) says how to get one from the live map in a minute, without recordings, and how to run several parts at once:

```bash
cd frontend && node e2e/smoke.mjs --site DIR --only NAME
```

`--live` runs the two phones in a group: it starts a group server on this machine and never touches the live one. `--builds DIR` keeps the built sites for the next run.
