# The browser test without a map build

`frontend/e2e/smoke.mjs` drives the real app against a folder laid out like the map's bucket. Building that folder takes recordings, and they are not in this repository. A copy of the live map's files does the same job. It is about 280 MB and takes about a minute; keep it outside the repository.

```bash
python3 - /tmp/site <<'PY'
import json, os, sys, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

BASE, site = 'https://tiles.siterkep.hu/', sys.argv[1]

def get(key):
    path = os.path.join(site, key)
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        # Cloudflare refuses Python's own name
        ask = urllib.request.Request(BASE + urllib.parse.quote(key), headers={'User-Agent': 'skimap-browser-test'})
        with urllib.request.urlopen(ask) as r, open(path, 'wb') as f:
            f.write(r.read())
    return path

live = json.load(open(get('latest.json')))
for key in ('basemap', 'hillshade', 'euhillshade', 'huts'):
    live.pop(key, None)
json.dump(live, open(os.path.join(site, 'latest.json'), 'w'))

keys = [v for k, v in live.items() if isinstance(v, str) and '/' in v and k not in ('glyphs', 'sprite')]
keys += [live['sprite'] + end for end in ('.json', '.png', '@2x.json', '@2x.png')]
keys += [live['glyphs'].format(fontstack=f'Noto Sans {f}', range=f'{a}-{a + 255}')
         for f in ('Regular', 'Medium', 'Italic') for a in range(0, 65536, 256)]
with ThreadPoolExecutor(16) as pool:
    list(pool.map(get, keys))
    areas = json.load(open(get(live['areas'])))['areas']
    routes = json.load(open(get(live['routeseu'])))['areas']
    list(pool.map(get, [f'cards/eu/{a["card"]}.json' for a in areas if a.get('card')]
                  + [f'status/{a["status"]}.json' for a in areas if a.get('status')]
                  + [f'routes/eu/{r[5]}.json' for r in routes]))
PY
curl -sf https://siterkep.hu/map_data.json -o frontend/public/map_data.json   # git-ignored
```

Then:

```bash
cd frontend && node e2e/smoke.mjs --site /tmp/site --only resort   # the names are in the first lines of smoke.mjs
rm -rf /tmp/skimap-e2e-*
```

What the copy leaves out, and why:

- `basemap` and `hillshade` are 1 GB. Parts that need the background map skip those steps.
- `euhillshade` is a folder of pictures, not one file. Left in `latest.json`, it gives errors for missing files.
- `huts`: a hut lies under a tap of the part `viewport`. For the part `huts`, take it out of the list of left-out keys.

## Several parts at once

The ports are fixed, so each part needs a network of its own. The browser says it is offline unless that network has a connected card: a pair of `veth` cards works, a `tap` card alone does not. `ip` comes with the package `iproute2`. Run one part on its own first with `--builds /tmp/builds`; the others then use the same built sites.

```bash
cd frontend && for part in viewport offline sun; do
  unshare -n sh -c "ip link set lo up; ip link add v0 type veth peer name v1; ip addr add 10.9.0.1/24 dev v0
    ip link set v0 up; ip link set v1 up
    node e2e/smoke.mjs --site /tmp/site --builds /tmp/builds --only $part" > /tmp/$part.log 2>&1 &
done; wait; tail -n 3 /tmp/viewport.log /tmp/offline.log /tmp/sun.log
```

## After a change of the map build

The copy shows what is live, not what your change would build. `python -m tools.build_tiles --local DIR --skip-basemap --eu-minutes 0` builds the folder from GPX files in `build/gpx`. It needs `requirements-tiles.txt`, the renderer built with `cargo build --release --manifest-path ski_renderer/Cargo.toml`, `python tools/fetch_lifts.py`, `python tools/fetch_runs.py`, and tippecanoe 2.79 from source: the 2.49 that `apt-get` installs drops slope and lift names.
