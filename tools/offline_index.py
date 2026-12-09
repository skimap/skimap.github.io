"""offline.json: per resort, the extent a phone can save for offline use, its exact download size
and the tile IDs each PMTiles archive holds there. The app downloads exactly those tiles.

    python -m tools.offline_index SITE_DIR POINTS_CSV   # index a local site (for end-to-end checks)

Format (tile lists are run-length: first tile ID, number of consecutive IDs, ascending):
    {"format": 1, "json": {"descents": <bytes>, "segstats": <bytes>, "routes": <bytes>},
     "areas": {"<resort>": {"point": [lat, lon], "bbox": [w, s, e, n], "bytes": <bytes>, "sun": <bytes, when sun.bin lists it>,
                            "archives": {"tracks": {"bytes": <bytes>, "tiles": [start, count, ...]}}}}}
"""
import csv
import json
import math
import sys
from pathlib import Path
from typing import Callable

from pmtiles.tile import Entry, deserialize_directory, deserialize_header, find_tile, zxy_to_tileid

from tools.sun_format import sun_area_bytes

ASSIGN_KM = 15         # a descent belongs to the nearest resort point within this distance
PAD_KM = 1             # the extent grows by this around the descents
EMPTY_BOX_KM = 5       # a resort without descents gets a box of this size around its point
CAP_KM = 30            # no extent is larger than this around the resort point
REGION_PAD_KM = 20     # the basemap's low-zoom tier reaches this far beyond the extent
REGION_MAX_ZOOM = 10   # ... up to this zoom

KM_PER_DEG = 111.195
ARCHIVES = ('basemap', 'hillshade', 'tracks', 'heat', 'surface', 'segments')
JSON_FILES = ('descents', 'segstats', 'routes')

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


def area_boxes(points_csv: Path, resorts: dict[str, list[float]]) -> dict[str, list[float]]:
    """name -> [w, s, e, n]: the descents assigned to each resort, padded, capped around its point."""
    boxes: dict[str, list[float]] = {}
    for w, s, e, n, clon, clat in _descent_boxes(points_csv):
        near = min(((_km_between(clat, clon, *pt), name) for name, pt in resorts.items()), default=None)
        if near is None or near[0] > ASSIGN_KM:
            continue
        b = boxes.setdefault(near[1], [w, s, e, n])
        b[:] = [min(b[0], w), min(b[1], s), max(b[2], e), max(b[3], n)]
    out = {}
    for name, (lat, lon) in resorts.items():
        dlon_cap, dlat_cap = _deg(CAP_KM / 2, lat)
        if name in boxes:
            w, s, e, n = boxes[name]
            dlon, dlat = _deg(PAD_KM, lat)
            w, s, e, n = w - dlon, s - dlat, e + dlon, n + dlat
        else:
            dlon, dlat = _deg(EMPTY_BOX_KM / 2, lat)
            w, s, e, n = lon - dlon, lat - dlat, lon + dlon, lat + dlat
        out[name] = [max(w, lon - dlon_cap), max(s, lat - dlat_cap), min(e, lon + dlon_cap), min(n, lat + dlat_cap)]
    return out


def _tile_x(lon: float, z: int) -> int:
    return min(max(int((lon + 180) / 360 * 2 ** z), 0), 2 ** z - 1)


def _tile_y(lat: float, z: int) -> int:
    lat = min(max(lat, -85.0511), 85.0511)
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2 ** z
    return min(max(int(y), 0), 2 ** z - 1)


def _tile_ids(bbox: list[float], z: int) -> list[int]:
    w, s, e, n = bbox
    return [zxy_to_tileid(z, x, y) for x in range(_tile_x(w, z), _tile_x(e, z) + 1)
            for y in range(_tile_y(n, z), _tile_y(s, z) + 1)]


class _Archive:
    """Looks tiles up in an archive's directories, reading each leaf directory at most once."""

    def __init__(self, source: ByteSource):
        self.source = source
        self.header = deserialize_header(source(0, 127))
        self._dirs: dict[tuple[int, int], list[Entry]] = {}

    def _dir(self, offset: int, length: int) -> list[Entry]:
        if (offset, length) not in self._dirs:
            self._dirs[offset, length] = deserialize_directory(self.source(offset, length))
        return self._dirs[offset, length]

    def length(self, tile_id: int) -> int | None:
        """Stored length of the tile, or None when the archive has no such tile."""
        h = self.header
        offset, length = h['root_offset'], h['root_length']
        for _ in range(4):
            entry = find_tile(self._dir(offset, length), tile_id)
            if entry is None:
                return None
            if entry.run_length > 0:
                return entry.length
            offset, length = h['leaf_directory_offset'] + entry.offset, entry.length
        return None


def _runs(ids: list[int]) -> list[int]:
    out: list[int] = []
    for tid in sorted(set(ids)):
        if out and tid == out[-2] + out[-1]:
            out[-1] += 1
        else:
            out += [tid, 1]
    return out


def _archive_tiles(archive: _Archive, key: str, bbox: list[float], region_bbox: list[float]) -> dict:
    h = archive.header
    ids: list[int] = []
    for z in range(h['min_zoom'], h['max_zoom'] + 1):
        ids += _tile_ids(region_bbox if key == 'basemap' and z <= REGION_MAX_ZOOM else bbox, z)
    found = {}
    for tid in ids:
        n = archive.length(tid)
        if n is not None:
            found[tid] = n
    return {'bytes': sum(found.values()), 'tiles': _runs(list(found))}


def build_offline_index(points_csv: Path, resorts: dict[str, list[float]], sources: dict[str, ByteSource],
                        json_sizes: dict[str, int],
                        sun_sizes: dict[str, int] | None = None) -> dict:
    archives = {k: _Archive(sources[k]) for k in ARCHIVES if k in sources}
    json_total = sum(json_sizes.values())
    areas = {}
    for name, bbox in area_boxes(points_csv, resorts).items():
        lat, lon = resorts[name]
        dlon, dlat = _deg(REGION_PAD_KM, lat)
        region = [bbox[0] - dlon, bbox[1] - dlat, bbox[2] + dlon, bbox[3] + dlat]
        listed = {k: _archive_tiles(a, k, bbox, region) for k, a in archives.items()}
        areas[name] = {'point': [lat, lon], 'bbox': [round(v, 5) for v in bbox],
                       'bytes': sum(a['bytes'] for a in listed.values()) + json_total, 'archives': listed}
        if sun_sizes and name in sun_sizes:
            areas[name]['sun'] = sun_sizes[name]
            areas[name]['bytes'] += sun_sizes[name]
    return {'format': 1, 'json': dict(json_sizes), 'areas': areas}


def write_offline_index(points_csv: Path, resorts: dict[str, list[float]], sources: dict[str, ByteSource],
                        json_sizes: dict[str, int], out: Path,
                        sun_sizes: dict[str, int] | None = None) -> Path:
    index = build_offline_index(points_csv, resorts, sources, json_sizes, sun_sizes)
    out.write_text(json.dumps(index, separators=(',', ':')))
    return out


def load_resorts() -> dict[str, list[float]]:
    path = Path(__file__).resolve().parent.parent / 'frontend' / 'public' / 'map_data.json'
    return json.loads(path.read_text())['ski_areas']


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 2:
        sys.exit(__doc__)
    site, points = Path(args[0]), Path(args[1])
    latest = site / 'latest.json'
    manifest = json.loads(latest.read_text())
    sources = {k: local_source(site / manifest[k]) for k in ARCHIVES if k in manifest}
    sizes = {k: (site / manifest[k]).stat().st_size for k in JSON_FILES if k in manifest}
    sun_sizes = sun_area_bytes(site / manifest['sun']) if 'sun' in manifest else None
    out = write_offline_index(points, load_resorts(), sources, sizes,
                              site / 'v' / manifest['version'] / 'offline.json', sun_sizes)
    manifest['offline'] = out.relative_to(site).as_posix()
    latest.write_text(json.dumps(manifest, indent=1))
    print(f'wrote {out}')


if __name__ == '__main__':
    main()
