// Shareable view in the address: #zoom/lat/lon, plus /heat for the heat map and /sun for the sun map. Links made by
// earlier versions of the site keep working.
import type {LayerId} from '../legend'

export interface HashView {
    zoom: number;
    /** [lat, lon] */
    center: [number, number];
    layer?: LayerId;
}

const HASH = /^#(\d{1,2}(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)(?:\/(piste|heat|sun))?$/;

export function parseHash(hash: string): HashView | null {
    const m = HASH.exec(hash);
    if (!m) return null;
    const [zoom, lat, lon] = [+m[1], +m[2], +m[3]];
    if (zoom > 19 || Math.abs(lat) > 85 || Math.abs(lon) > 180) return null;
    return {zoom, center: [lat, lon], layer: m[4] as LayerId | undefined};
}

export function hashFor(zoom: number, lat: number, lon: number, layer: LayerId): string {
    const z = Math.round(zoom);
    const p = z >= 12 ? 5 : 3;
    return `#${z}/${lat.toFixed(p)}/${lon.toFixed(p)}${layer === 'heat' || layer === 'sun' ? `/${layer}` : ''}`;
}

/** Whether a pasted view link is the view the map already shows (same zoom, centre and layer, as the address writes them). */
export function isSameView(pasted: HashView, currentHash: string, currentLayer: LayerId): boolean {
    return hashFor(pasted.zoom, ...pasted.center, pasted.layer ?? currentLayer) === currentHash;
}

/** The layer remembered from the last visit (localStorage): heat and sun survive, anything else is the piste layer. */
export function storedLayer(value: string | null): LayerId {
    return value === 'heat' || value === 'sun' ? value : 'piste';
}

/** The layer that is really shown: a layer the site has no data for (heat, sun) falls back to the piste layer. */
export function resolveLayer(layer: LayerId, has: {heat?: string; sun?: string; suneu?: string}): LayerId {
    return layer === 'sun' && (has.sun || has.suneu) ? 'sun' : layer === 'heat' && has.heat ? 'heat' : 'piste';
}
