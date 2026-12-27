// How much sun every sample gets, for the map. The run card's strip has whole states (strip.ts); here the light fades
// from one to the other, so that nothing jumps while the time slider moves.
import {localToDate, type Slot} from './clock'
import {hourAt, type Forecast} from './forecast'
import type {SunBlock} from './format'
import {DIRS, lightState, STATES} from './light'
import {sunPosition} from './position'

/** Degrees the sun climbs over the skyline from full shade to full sun. Half way is where isSunlit changes. */
const FADE_DEG = 1;
/** The last minutes of an hour, in which the clouds of the next hour come in. */
const CLOUD_FADE_MIN = 10;
/** Steps of a fade: finer ones cannot be seen, and each step repaints the pieces that took it. */
export const SHINE_STEPS = 32;
const TONE_STEPS = 4;

/** 0 (full shade) to SHINE_STEPS (full sun) for every sample. */
export function shineAt(block: SunBlock, slot: Slot, out?: Uint8Array): Uint8Array {
    const n = block.lon.length;
    const res = out && out.length === n ? out : new Uint8Array(n);
    const {azimuth, elevation} = sunPosition(localToDate(block.info.tz, slot.ymd, slot.minutes), block.info.lat, block.info.lon);
    if (!(elevation > 0) || !Number.isFinite(azimuth)) return res.fill(0);
    const pos = ((azimuth % 360 + 360) % 360) / (360 / DIRS);
    const i0 = Math.floor(pos) % DIRS;
    const i1 = (i0 + 1) % DIRS;
    const f = pos - Math.floor(pos);
    for (let s = 0, at = 0; s < n; s++, at += DIRS) {
        // At least half a fade high, so that the light also starts from nothing over a flat horizon.
        const skyline = Math.max(FADE_DEG / 2, (block.horizon[at + i0] * (1 - f) + block.horizon[at + i1] * f) / 2);
        res[s] = Math.round(Math.min(1, Math.max(0, (elevation - skyline) / FADE_DEG + 0.5)) * SHINE_STEPS);
    }
    return res;
}

/** The light of the sunny pieces under the clouds: 0 sun, 1 dim, 2 flat, and in between while an hour ends. */
export function toneAt(f: Forecast | null, slot: Slot): number {
    const tone = (minutes: number) => STATES.indexOf(lightState(true, hourAt(f, slot.ymd, minutes)?.cloud ?? null));
    const now = tone(slot.minutes);
    const into = slot.minutes % 60 - (60 - CLOUD_FADE_MIN);
    if (into <= 0) return now;
    const next = tone((Math.floor(slot.minutes / 60) + 1) * 60);
    return Math.round((now + (next - now) * into / CLOUD_FADE_MIN) * TONE_STEPS) / TONE_STEPS;
}
