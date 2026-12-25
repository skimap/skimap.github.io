// Which sun area a point is in: the one whose slopes are there. A recorded one (sun.bin) goes before a European
// one (sun-eu.bin) that holds the point too, because its data reaches over into the next valley. Between areas it is
// the one with the nearest slopes. Every European area has weather; only some have a sun block yet (length 0 until a
// build has computed it).
import type {SunDirectory, SunResortInfo} from './format'

/** How far an area's centre may be from a point that none of its slopes are near. */
export const MAIN_KM = 40;
export const EU_KM = 15;
const PAD_KM = 0.5, KM_PER_DEG = 111.195;

/** Kilometres from the point to the area's box, 0 inside it and within half a kilometre around. */
function boxKm({bbox: [w, s, e, n]}: Pick<SunResortInfo, 'bbox'>, lat: number, lon: number): number {
    const kLon = KM_PER_DEG * Math.max(0.01, Math.cos(lat * Math.PI / 180));
    const x = Math.max(0, w - lon, lon - e) * kLon, y = Math.max(0, s - lat, lat - n) * KM_PER_DEG;
    return x <= PAD_KM && y <= PAD_KM ? 0 : Math.hypot(x, y);
}

/** The point is in the area's box, or within half a kilometre of it. */
export function holds(info: Pick<SunResortInfo, 'bbox'>, [lat, lon]: readonly [number, number]): boolean {
    return boxKm(info, lat, lon) === 0;
}

function nearest(dir: SunDirectory | null, lat: number, lon: number, maxKm: number): {info: SunResortInfo; box: number} | null {
    const kLon = KM_PER_DEG * Math.cos(lat * Math.PI / 180);
    let best: {info: SunResortInfo; box: number; centre: number} | null = null;
    for (const info of dir?.resorts ?? []) {
        const box = boxKm(info, lat, lon);
        const centre = Math.hypot((info.lon - lon) * kLon, (info.lat - lat) * KM_PER_DEG);
        if (box > 0 && centre > maxKm) continue;
        if (!best || box < best.box || (box === best.box && centre < best.centre)) best = {info, box, centre};
    }
    return best;
}

export function pickArea(main: SunDirectory | null, eu: SunDirectory | null, lat: number, lon: number):
    {dir: 'main' | 'eu'; info: SunResortInfo} | null {
    const recorded = nearest(main, lat, lon, MAIN_KM);
    if (recorded?.box === 0) return {dir: 'main', info: recorded.info};
    const area = nearest(eu, lat, lon, EU_KM);
    if (area && (!recorded || area.box < recorded.box)) return {dir: 'eu', info: area.info};
    return recorded && {dir: 'main', info: recorded.info};
}

/** The area has a sun block to load; without one it shows the weather only. */
export function blockWanted(info: SunResortInfo): boolean {
    return info.length > 0;
}
