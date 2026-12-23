// The tiles of an area's box, read from each archive's own directories. The zoom rule and the arithmetic
// are those of tools/offline_index.py, which sizes the same tiles for offline.json.
import {findTile, PMTiles, zxyToTileId} from 'pmtiles'

import {REGION_MAX_ZOOM} from '../map/style'
import type {OfflineArea} from './extents'
import type {ArchiveKey} from './store'

export interface TileRef { z: number; x: number; y: number; bytes: number }

export interface Directory {
    minZoom: number;
    maxZoom: number;
    /** Stored bytes of a tile, null when the archive has no such tile. */
    length(z: number, x: number, y: number): Promise<number | null>;
}

const REGION_PAD_KM = 20;
const KM_PER_DEG = 111.195;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** [x, y] of every tile of the box at zoom z, column by column. */
export function boxTiles(bbox: OfflineArea['bbox'], z: number): Array<[number, number]> {
    const size = 2 ** z;
    const col = (lon: number) => clamp(Math.trunc((lon + 180) / 360 * size), 0, size - 1);
    const row = (lat: number) => {
        const rad = clamp(lat, -85.0511, 85.0511) * Math.PI / 180;
        return clamp(Math.trunc((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2 * size), 0, size - 1);
    };
    const [w, s, e, n] = bbox;
    const tiles: Array<[number, number]> = [];
    for (let x = col(w); x <= col(e); x++) {
        for (let y = row(n); y <= row(s); y++) tiles.push([x, y]);
    }
    return tiles;
}

/** The box the basemap's low zooms cover: REGION_PAD_KM beyond the area's. */
export function regionBox({point, bbox}: Pick<OfflineArea, 'point' | 'bbox'>): OfflineArea['bbox'] {
    const dlat = REGION_PAD_KM / KM_PER_DEG;
    const dlon = REGION_PAD_KM / (KM_PER_DEG * Math.cos(point[0] * Math.PI / 180));
    return [bbox[0] - dlon, bbox[1] - dlat, bbox[2] + dlon, bbox[3] + dlat];
}

export async function areaTiles(dir: Directory, key: ArchiveKey, area: Pick<OfflineArea, 'point' | 'bbox'>): Promise<TileRef[]> {
    const region = key === 'basemap' ? regionBox(area) : area.bbox;
    const refs: TileRef[] = [];
    for (let z = dir.minZoom; z <= dir.maxZoom; z++) {
        for (const [x, y] of boxTiles(z <= REGION_MAX_ZOOM ? region : area.bbox, z)) {
            const bytes = await dir.length(z, x, y);
            if (bytes !== null) refs.push({z, x, y, bytes});
        }
    }
    return refs;
}

export async function pmtilesDirectory(archive: PMTiles): Promise<Directory> {
    const header = await archive.getHeader();
    return {
        minZoom: header.minZoom,
        maxZoom: header.maxZoom,
        async length(z, x, y) {
            if (z < header.minZoom || z > header.maxZoom) return null;
            const id = zxyToTileId(z, x, y);
            let offset = header.rootDirectoryOffset;
            let length = header.rootDirectoryLength;
            // As deep as pmtiles itself follows leaf directories.
            for (let depth = 0; depth <= 3; depth++) {
                const entry = findTile(await archive.cache.getDirectory(archive.source, offset, length, header), id);
                if (!entry) return null;
                if (entry.runLength > 0) return entry.length;
                offset = header.leafDirectoryOffset + entry.offset;
                length = entry.length;
            }
            return null;
        },
    };
}
