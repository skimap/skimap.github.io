// Offline, a tile missing from this map version is served from an area saved from another one
// (areas.ts alternativeUrls). Slope section ids differ from build to build, so once that happened to an
// archive carrying them, the ids hidden on this version must not be applied to what is on the map.

/** segments.pmtiles holds the sections, europe.pmtiles the stretches they cover. */
const WITH_SECTION_IDS = /\/(segments|europe)\.pmtiles$/;

// Sticky until the app starts again: the map keeps the tiles it was given.
let foreign = false;
const listeners = new Set<() => void>();

/** A tile asked from `asked` was served from the archive `served`. */
export function noteTileFrom(asked: string, served: string): void {
    if (foreign || served === asked || !WITH_SECTION_IDS.test(served)) return;
    foreign = true;
    listeners.forEach(f => f());
}

export const foreignSections = (): boolean => foreign;

export function subscribeForeign(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
