// Which sun area the map centre is in: a track resort's (sun.bin) within 40 km first, else the
// nearest European ski area (sun-eu.bin) within 15 km. Every European area has weather; only some
// have a sun block yet (length 0 until a build has computed it).
import {pickResort, type SunDirectory, type SunResortInfo} from './format'

export const MAIN_KM = 40;
export const EU_KM = 15;

export function pickArea(main: SunDirectory | null, eu: SunDirectory | null, lat: number, lon: number):
    {dir: 'main' | 'eu'; info: SunResortInfo} | null {
    const near = main && pickResort(main, lat, lon, MAIN_KM);
    if (near) return {dir: 'main', info: near};
    const area = eu && pickResort(eu, lat, lon, EU_KM);
    return area ? {dir: 'eu', info: area} : null;
}

/** The area has a sun block to load; without one it shows the weather only. */
export function blockWanted(info: SunResortInfo): boolean {
    return info.length > 0;
}
