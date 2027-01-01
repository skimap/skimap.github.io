# Faster tests, and ski area links that open at the area: design

**Why.** The Python tests took 4 to 5.5 minutes in each pull request, deploy and map build. And a link to a ski area (`/t/<name>`) drew all of Europe first: on slow mobile data the slopes came after 10 to 16 seconds.

**What changes: tests**

1. *All cores* (`pytest -n auto`, pytest-xdist). It is pinned in a file of its own, `requirements-tests.txt`. The map build installs it into a separate folder, because the installed packages are in the key of every kept result (`code_key` in `tools/stage_cache.py`): among them it would make the build recompute everything.
2. *No waiting* (`tests/conftest.py`). Python's test servers look only every half second whether they should stop; now every 0.02 s.
3. *Lists read once* (`tests/conftest.py`). The lists of towns and of ski area names were read again in about 110 tests.

Every process must find the same test names, so nothing that changes with the clock may be in a parameter: gzip writes the time into its bytes, hence `mtime=0` in `tests/test_fetch_day.py`.

**What changes: links**

1. `tools/area_pages.py` writes a `skimap:area` meta into each area's page: the box of a recorded area, and the row of `areas.json` for one that nobody has recorded.
2. The app starts the map there (`frontend/src/resort/pageArea.ts`), with the same margins that opening the card uses, so the map does not move again. An address that names a view (`#…`) goes first.
3. With the row, the card of an unrecorded area opens without the two lists (440 KB). If that card is gone from the map since, the lists are asked as before.
4. Once the person has moved the map, it is not pulled back. While the card is on its way, no neighbouring area is offered.

**Measured**

- Python tests in a cloud session with 4 cores: 292 s before, 65 s after. With the tools of the map build, so that none is skipped: 81 s.
- Links, emulated phone, 1.6 Mbit/s, 150 ms, 4x slower processor, 3 runs each, seconds:

| | Slopes before | after | Card before | after | Whole map before | after |
|---|---|---|---|---|---|---|
| Alta Badia (recorded) | 9.7 | 7.1 | 7.5 | 7.5 | 19.7 | 18.4 |
| Vogel (not recorded) | 15.9 | 9.2 | 12.4 | 6.2 | 22.3 | 14.1 |

**Limits.** Somebody who has the app already gets its page from the service worker, without the meta, and opens the area as before. So does a link to an area that has no page yet.

**Not chosen**

- Only the middle of an unrecorded area in its page: the slopes came sooner, but the card 7 seconds later, behind the map's own files.
- The whole card in the page: 3,078 more files to read in every deploy.
