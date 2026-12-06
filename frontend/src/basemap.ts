// Basemap configuration.
//
// CARTO's raster basemaps (basemaps.cartocdn.com) require an API key since autumn 2026;
// without one every tile is an "API KEY REQUIRED" placeholder. The key is read at build
// time from VITE_CARTO_API_KEY (frontend/.env.local locally, a repository secret in CI).
// It ends up in the public JS bundle and in every tile URL, as CARTO intends for browser use.
// Without a key we fall back to standard OpenStreetMap tiles so the map is never blank.

export interface BasemapConfig {
    url: string;
    attribution: string;
    maxNativeZoom: number;
}

const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const cartoKey = (import.meta.env.VITE_CARTO_API_KEY ?? '').trim();

export const basemap: BasemapConfig = cartoKey
    ? {
        url: `https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png?key=${encodeURIComponent(cartoKey)}`,
        attribution: `${OSM_ATTRIBUTION} &copy; <a href="https://carto.com/attributions">CARTO</a>`,
        maxNativeZoom: 20,
    }
    : {
        url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        attribution: OSM_ATTRIBUTION,
        maxNativeZoom: 19,
    };

if (!cartoKey) {
    console.warn('VITE_CARTO_API_KEY is not set: using OpenStreetMap tiles instead of CARTO Positron.');
}
