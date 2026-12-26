"""offline.json: every ski area a phone can save for offline use, with its box and the size of each part.
The app works out the tiles of a box from each archive's own directory, so none are listed here.

    python -m tools.offline_index SITE_DIR POINTS_CSV [RUNS]   # index a local site (for end-to-end checks)

RUNS is the europe stage's eu_all_runs.geojsonl; without it only the resorts of map_data.json are listed.

Format 2, sizes in bytes:
    {"format": 2,
     "json": {"descents": n, "segstats": n, "routes": n, "routeseu": n, "areas": n, "resorts": n, "huts": n},    only what exists
     "archives": ["basemap", "hillshade", "tracks", "heat", "surface", "segments", "europe"],
     "areas": [[id, name, was, lat, lon, west, south, east, north, sunFile, sunName, sunBytes, shadeBytes,
                [bytes per archive]], ...]}                                             sorted by id

name is null when the area has none. was is the resort's name in map_data.json, under which earlier saves
are kept, or null. sunFile is 0 (no sun data), 1 (sun.bin) or 2 (sun-eu.bin) and sunName the entry's name
in that file. shadeBytes counts the European terrain shading tiles of the box. An archive that is not in
this build has 0.
"""
import csv
import json
import math
import sys
from pathlib import Path
from typing import Callable

import numpy as np
from pmtiles.tile import deserialize_directory, deserialize_header

from tools.europe_hillshade import LOW, PREFIX as SHADE_PREFIX, ZOOM as SHADE_ZOOM
from tools.sun_format import read_directory, sun_area_bytes
from tools.upload_r2 import LocalClient, _list_sizes

ASSIGN_KM = 15         # a descent belongs to the nearest resort point within this distance
SAME_NAME_KM = 15      # a resort is the European area of the same name within this distance ...
SAME_PLACE_KM = 2      # ... else whichever area is this close
PAD_KM = 1             # the extent grows by this around the runs and descents
EMPTY_BOX_KM = 5       # an area with neither gets a box of this size around its point
CAP_KM = 30            # no extent is larger than this around the area's point
REGION_PAD_KM = 20     # the basemap's low-zoom tier reaches this far beyond the extent
REGION_MAX_ZOOM = 10   # ... up to this zoom

KM_PER_DEG = 111.195
ARCHIVES = ('basemap', 'hillshade', 'tracks', 'heat', 'surface', 'segments', 'europe')
JSON_FILES = ('descents', 'segstats', 'routes', 'routeseu', 'areas', 'resorts', 'huts')
BATCH = 256  # areas looked up at once: bounds the memory the tile IDs take

ByteSource = Callable[[int, int], bytes]  # (offset, length) -> bytes


def local_source(path: Path) -> ByteSource:
    def read(offset: int, length: int) -> bytes:
        with open(path, 'rb') as f:
            f.seek(offset)
            return f.read(length)
    return read


def bucket_source(client, bucket: str, key: str) -> ByteSource:
    def read(offset: int, length: int) -> bytes:
        return client.get_object(Bucket=bucket, Key=key, Range=f'bytes={offset}-{offset + length - 1}')['Body'].read()
    return read


def _km_between(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(a))


def _deg(km: float, lat: float) -> tuple[float, float]:
    """(degrees of longitude, degrees of latitude) that span km at this latitude."""
    return km / (KM_PER_DEG * math.cos(math.radians(lat))), km / KM_PER_DEG


def _descent_boxes(points_csv: Path) -> list[tuple[float, float, float, float, float, float]]:
    """Per descent: min lon, min lat, max lon, max lat, centroid lon, centroid lat."""
    acc: dict[str, list[float]] = {}
    with open(points_csv, newline='') as f:
        rows = csv.reader(f)
        head = next(rows, None)
        if head is None:
            return []
        i_d, i_lon, i_lat = head.index('d'), head.index('lon'), head.index('lat')
        for row in rows:
            lon, lat = float(row[i_lon]), float(row[i_lat])
            a = acc.get(row[i_d])
            if a is None:
                acc[row[i_d]] = [lon, lat, lon, lat, lon, lat, 1]
            else:
                a[0], a[1] = min(a[0], lon), min(a[1], lat)
                a[2], a[3] = max(a[2], lon), max(a[3], lat)
                a[4] += lon
                a[5] += lat
                a[6] += 1
    return [(a[0], a[1], a[2], a[3], a[4] / a[6], a[5] / a[6]) for a in acc.values()]


def _join(boxes: dict, key, box) -> None:
    """Grow boxes[key] ([w, s, e, n]) to hold box."""
    b = boxes.setdefault(key, list(box))
    b[:] = [min(b[0], box[0]), min(b[1], box[1]), max(b[2], box[2]), max(b[3], box[3])]


def _resort_boxes(points_csv: Path, resorts: dict[str, list[float]]) -> dict[str, list[float]]:
    """name -> the box of the descents assigned to each resort that has any."""
    boxes: dict[str, list[float]] = {}
    for w, s, e, n, clon, clat in _descent_boxes(points_csv):
        near = min(((_km_between(clat, clon, *pt), name) for name, pt in resorts.items()), default=None)
        if near is not None and near[0] <= ASSIGN_KM:
            _join(boxes, near[1], (w, s, e, n))
    return boxes


def _run_boxes(runs_geojsonl: Path) -> dict[str, list[float]]:
    """Area id -> the box of its runs in eu_all_runs.geojsonl."""
    boxes: dict[str, list[float]] = {}
    with open(runs_geojsonl, encoding='utf-8') as f:
        for line in f:
            if not line.strip():
                continue
            feat = json.loads(line)
            area = feat['properties'].get('area')
            if area:
                lons, lats = zip(*(p[:2] for p in feat['geometry']['coordinates']))
                _join(boxes, area, (min(lons), min(lats), max(lons), max(lats)))
    return boxes


def _area_box(raw: list[float] | None, lat: float, lon: float) -> list[float]:
    """The extent to save: raw padded and capped around the point, rounded outwards to 4 decimals."""
    box = None
    if raw:
        dlon, dlat = _deg(PAD_KM, lat)
        cap_lon, cap_lat = _deg(CAP_KM / 2, lat)
        box = (max(raw[0] - dlon, lon - cap_lon), max(raw[1] - dlat, lat - cap_lat),
               min(raw[2] + dlon, lon + cap_lon), min(raw[3] + dlat, lat + cap_lat))
    if box is None or box[0] >= box[2] or box[1] >= box[3]:  # nothing to go by, or all of it beyond the cap
        dlon, dlat = _deg(EMPTY_BOX_KM / 2, lat)
        box = (lon - dlon, lat - dlat, lon + dlon, lat + dlat)
    return [math.floor(box[0] * 1e4) / 1e4, math.floor(box[1] * 1e4) / 1e4,
            math.ceil(box[2] * 1e4) / 1e4, math.ceil(box[3] * 1e4) / 1e4]


def _match(resorts: dict[str, list[float]], areas: list[dict]) -> dict[str, str]:
    """Area id -> the resort that is this area. An area two resorts would take goes to the nearer one."""
    wanted = []
    for name, (lat, lon) in resorts.items():
        near = [(_km_between(lat, lon, a['lat'], a['lon']), a) for a in areas]
        found = [(km, a['id']) for km, a in near if a.get('name') == name and km <= SAME_NAME_KM] \
            or [(km, a['id']) for km, a in near if km <= SAME_PLACE_KM]
        if found:
            km, aid = min(found)
            wanted.append((km, name, aid))
    taken: dict[str, str] = {}
    for _, name, aid in sorted(wanted):
        taken.setdefault(aid, name)
    return taken


def _tile_x(lon: float, z: int) -> int:
    return min(max(int((lon + 180) / 360 * 2 ** z), 0), 2 ** z - 1)


def _tile_y(lat: float, z: int) -> int:
    lat = min(max(lat, -85.0511), 85.0511)
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2 ** z
    return min(max(int(y), 0), 2 ** z - 1)


def _tile_span(bbox: list[float], z: int) -> tuple[int, int, int, int]:
    """First column, first row, number of columns and of rows of the tiles of a box."""
    w, s, e, n = bbox
    x, y = _tile_x(w, z), _tile_y(n, z)
    return x, y, _tile_x(e, z) - x + 1, _tile_y(s, z) - y + 1


def _box_ids(boxes: list[list[float]], z: int) -> tuple[np.ndarray, np.ndarray]:
    """(tile IDs, index of the box each belongs to) for the tiles of every box at zoom z."""
    x0, y0, nx, ny = np.array([_tile_span(b, z) for b in boxes], np.int64).T
    count = nx * ny
    owner = np.repeat(np.arange(len(boxes)), count)
    local = np.arange(count.sum()) - np.repeat(np.cumsum(count) - count, count)
    x, y = x0[owner] + local // ny[owner], y0[owner] + local % ny[owner]
    # pmtiles.tile.zxy_to_tileid on arrays: the Hilbert curve, one bit of the zoom at a time
    ids = np.full(len(x), ((1 << 2 * z) - 1) // 3, np.int64)
    for a in range(z - 1, -1, -1):
        s = 1 << a
        rx, ry = x & s, y & s
        ids += ((3 * rx) ^ ry) << a
        flip = (ry == 0) & (rx != 0)
        x, y = np.where(flip, s - 1 - x, x), np.where(flip, s - 1 - y, y)
        x, y = np.where(ry == 0, y, x), np.where(ry == 0, x, y)
    return ids, owner


class _Archive:
    """Looks tiles up in an archive's directories, reading each leaf directory at most once."""

    def __init__(self, source: ByteSource):
        self.source = source
        self.header = deserialize_header(source(0, 127))
        self._dirs: dict[tuple[int, int], np.ndarray] = {}

    def _dir(self, offset: int, length: int) -> np.ndarray:
        """The directory's entries as rows of tile ID, run length, offset, length."""
        if (offset, length) not in self._dirs:
            entries = deserialize_directory(self.source(offset, length))
            self._dirs[offset, length] = np.array(
                [(e.tile_id, e.run_length, e.offset, e.length) for e in entries], np.int64).reshape(-1, 4).T
        return self._dirs[offset, length]

    def lengths(self, tile_ids: np.ndarray) -> np.ndarray:
        """Stored length of each tile, 0 where the archive has no such tile."""
        out = np.zeros(len(tile_ids), np.int64)
        h = self.header

        def look(offset: int, length: int, which: np.ndarray, depth: int) -> None:
            ids, runs, offsets, lengths = self._dir(offset, length)
            i = np.searchsorted(ids, tile_ids[which], side='right') - 1
            which, i = which[i >= 0], i[i >= 0]
            leaf = runs[i] == 0  # such an entry points to a further directory
            hit = tile_ids[which] - ids[i] < runs[i]
            out[which[hit]] = lengths[i[hit]]
            if depth < 3:
                for k in np.unique(i[leaf]):
                    look(h['leaf_directory_offset'] + int(offsets[k]), int(lengths[k]), which[leaf][i[leaf] == k],
                         depth + 1)

        look(h['root_offset'], h['root_length'], np.arange(len(tile_ids)), 0)
        return out


def _archive_bytes(archive: _Archive, boxes: list, low_boxes: list) -> np.ndarray:
    """Per box, the stored bytes of its tiles over the archive's zooms; up to REGION_MAX_ZOOM the tiles
    are those of low_boxes."""
    total = np.zeros(len(boxes), np.int64)
    for z in range(archive.header['min_zoom'], archive.header['max_zoom'] + 1):
        used = low_boxes if z <= REGION_MAX_ZOOM else boxes
        for start in range(0, len(used), BATCH):
            batch = used[start:start + BATCH]
            ids, owner = _box_ids(batch, z)
            sums = np.bincount(owner, weights=archive.lengths(ids), minlength=len(batch))
            total[start:start + len(batch)] += sums.astype(np.int64)
    return total


def shade_sizes(client, bucket: str) -> dict[tuple[int, int, int], int]:
    """(z, x, y) -> bytes of every European terrain shading tile in the bucket."""
    out = {}
    for key, size in _list_sizes(client, bucket, SHADE_PREFIX):
        z, x, y = key[len(SHADE_PREFIX):].removesuffix('.png').split('/')
        out[int(z), int(x), int(y)] = size
    return out


def _shade_bytes(shade: dict, boxes: list) -> np.ndarray:
    """Per box, the bytes of its shading tiles."""
    total = np.zeros(len(boxes), np.int64)
    for z in range(LOW, SHADE_ZOOM + 1):
        grid = np.zeros((1 << z, 1 << z), np.int64)
        for (tz, x, y), size in shade.items():
            if tz == z:
                grid[x, y] = size
        for i, box in enumerate(boxes):
            x, y, nx, ny = _tile_span(box, z)
            total[i] += grid[x:x + nx, y:y + ny].sum()
    return total


def sun_blocks(path: Path) -> dict[str, int]:
    """Name -> bytes a phone downloads, for the entries of a sun file that have data."""
    sizes = sun_area_bytes(path)
    return {r['name']: sizes[r['name']] for r in read_directory(Path(path).read_bytes())['resorts'] if r['length'] > 0}


def build_offline_index(points_csv: Path, resorts: dict[str, list[float]], sources: dict[str, ByteSource],
                        json_sizes: dict[str, int], sun_sizes: dict[str, int] | None = None,
                        areas: list[dict] | None = None, runs: Path | None = None,
                        eu_sun_sizes: dict[str, int] | None = None, shade: dict | None = None) -> dict:
    """The areas are those of areas.json plus the resorts; without areas or their runs, the resorts alone.
    sun_sizes and eu_sun_sizes are sun_blocks of sun.bin and sun-eu.bin, shade is shade_sizes."""
    from tools.europe_sun import unique_names  # here: europe_sun's own imports lead back to this module

    europe = areas is not None and runs is not None and Path(runs).exists()
    areas = areas if europe else []
    taken = _match(resorts, areas)
    run_boxes = _run_boxes(runs) if europe else {}
    descents = _resort_boxes(points_csv, resorts)
    eu_names = unique_names(areas)
    listed = [(a['id'], a.get('name') or None, taken.get(a['id']), (a['lat'], a['lon'])) for a in areas]
    matched = set(taken.values())
    listed += [(name, name, name, None) for name in resorts if name not in matched]

    rows, boxes, low_boxes = [], [], []
    for aid, name, was, point in sorted(listed, key=lambda a: a[0]):
        lat, lon = (round(v, 4) for v in (resorts[was] if was else point))
        raw: dict = {}
        for box in (run_boxes.get(aid), descents.get(was)):
            if box:
                _join(raw, aid, box)
        box = _area_box(raw.get(aid), lat, lon)
        dlon, dlat = _deg(REGION_PAD_KM, lat)
        boxes.append(box)
        low_boxes.append([box[0] - dlon, box[1] - dlat, box[2] + dlon, box[3] + dlat])
        sun = (0, None, 0)
        if was and was in (sun_sizes or {}):
            sun = (1, was, sun_sizes[was])
        elif eu_names.get(aid) in (eu_sun_sizes or {}):
            sun = (2, eu_names[aid], eu_sun_sizes[eu_names[aid]])
        rows.append([aid, was or name, was, lat, lon, *box, *sun])

    columns = [_shade_bytes(shade or {}, boxes)]
    for key in ARCHIVES:
        if key in sources and boxes:
            columns.append(_archive_bytes(_Archive(sources[key]), boxes, low_boxes if key == 'basemap' else boxes))
        else:
            columns.append(np.zeros(len(boxes), np.int64))
    for row, (shade_bytes, *archive_bytes) in zip(rows, np.stack(columns, axis=1).tolist()):
        row += [shade_bytes, archive_bytes]
    return {'format': 2, 'json': dict(json_sizes), 'archives': list(ARCHIVES), 'areas': rows}


def write_offline_index(out: Path, *args, **kwargs) -> Path:
    """build_offline_index(*args, **kwargs) as compact JSON."""
    index = build_offline_index(*args, **kwargs)
    out.write_text(json.dumps(index, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return out


def load_resorts() -> dict[str, list[float]]:
    path = Path(__file__).resolve().parent.parent / 'frontend' / 'public' / 'map_data.json'
    return json.loads(path.read_text())['ski_areas']


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    if len(args) not in (2, 3):
        sys.exit(__doc__)
    site, points = Path(args[0]), Path(args[1])
    latest = site / 'latest.json'
    manifest = json.loads(latest.read_text())
    sources = {k: local_source(site / manifest[k]) for k in ARCHIVES if k in manifest}
    sizes = {k: (site / manifest[k]).stat().st_size for k in JSON_FILES if k in manifest}
    areas = json.loads((site / manifest['areas']).read_text(encoding='utf-8'))['areas'] if 'areas' in manifest else None
    out = write_offline_index(
        site / 'v' / manifest['version'] / 'offline.json', points, load_resorts(), sources, sizes,
        sun_sizes=sun_blocks(site / manifest['sun']) if 'sun' in manifest else None,
        areas=areas, runs=Path(args[2]) if len(args) == 3 else None,
        eu_sun_sizes=sun_blocks(site / manifest['suneu']) if 'suneu' in manifest else None,
        shade=shade_sizes(LocalClient(site), 'local') if 'euhillshade' in manifest else None)
    manifest['offline'] = out.relative_to(site).as_posix()
    latest.write_text(json.dumps(manifest, indent=1))
    print(f'wrote {out}')


if __name__ == '__main__':
    main()
