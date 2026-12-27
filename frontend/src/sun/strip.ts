// Light state of a run through the day: one sunPosition per time step, one skyline test per sample.
import {CELLS, DAY_START, STEP, localToDate} from './clock'
import type {Forecast} from './forecast'
import {hourAt} from './forecast'
import {aspectDeg} from './format'
import type {SunBlock} from './format'
import {isSunlit, lightState, majority} from './light'
import type {LightState} from './light'
import {sunPosition} from './position'

/** CELLS states, 08:00 + 10 min * i: the majority over the edge's samples (a tie goes to the sunnier). */
export function edgeStrip(block: SunBlock, edge: number, ymd: string, f: Forecast | null): LightState[] {
    const e = block.edges[edge];
    const cells: LightState[] = [];
    for (let i = 0; i < CELLS; i++) {
        if (!e || e.count <= 0) { cells.push('shade'); continue; }
        const minutes = DAY_START + STEP * i;
        const pos = sunPosition(localToDate(block.info.tz, ymd, minutes), block.info.lat, block.info.lon);
        const cloud = hourAt(f, ymd, minutes)?.cloud ?? null;
        const states: LightState[] = [];
        for (let s = e.start; s < e.start + e.count; s++) states.push(lightState(isSunlit(block.horizon, s, pos), cloud));
        cells.push(majority(states));
    }
    return cells;
}

/** The commonest 45 degree sector of the edge's sample aspects, in degrees; null for flat ground. */
export function edgeAspect(block: SunBlock, edge: number): number | null {
    const e = block.edges[edge];
    if (!e) return null;
    const counts = new Array<number>(8).fill(0);
    let any = false;
    for (let s = e.start; s < e.start + e.count; s++) {
        const a = aspectDeg(block.aspect[s]);
        if (a === null) continue;
        counts[Math.round(a / 45) % 8]++;
        any = true;
    }
    if (!any) return null;
    let best = 0;
    for (let k = 1; k < 8; k++) if (counts[k] > counts[best]) best = k;
    return best * 45;
}
