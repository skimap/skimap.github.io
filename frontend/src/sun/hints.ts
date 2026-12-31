// Words for a run's day: which hours it is sunny and what the snow probably does. Keys and params only.
import {DAY_START, STEP, hhmm} from './clock'
import type {Hour, ForecastSource} from './forecast'
import type {LightState} from './light'
import type {StringKey} from '../i18n'

export interface Msg { key: StringKey; params?: Record<string, string | number> }
export interface HintInput { cells: LightState[]; aspect: number | null; tempC: number | null; snow24: number | null; slot: number; forecast: boolean;
    /** The snow model speaks for the snow (components/SnowTile.tsx), so only the light is said here. */
    model?: boolean }

const exposed = (s: LightState) => s === 'sun' || s === 'dim';

/** [startMin, endMin) of the runs of cells that are not shade. */
export function spans(cells: LightState[]): [number, number][] {
    const out: [number, number][] = [];
    let from = -1;
    for (let i = 0; i <= cells.length; i++) {
        const lit = i < cells.length && cells[i] !== 'shade';
        if (lit && from < 0) from = i;
        if (!lit && from >= 0) {
            out.push([DAY_START + from * STEP, DAY_START + i * STEP]);
            from = -1;
        }
    }
    return out;
}

/** The time at which the n-th minute of exposure has passed. */
function exposureReached(cells: LightState[], minutes: number): number | null {
    let got = 0;
    for (let i = 0; i < cells.length; i++) {
        if (exposed(cells[i])) got += STEP;
        if (got >= minutes) return DAY_START + (i + 1) * STEP;
    }
    return null;
}

/** Start of the first shade run of at least an hour that follows at least an hour of exposure. */
function icyAfter(cells: LightState[]): number | null {
    const need = 60 / STEP;
    let exposure = 0;
    for (let i = 0; i < cells.length; i++) {
        if (exposed(cells[i])) { exposure++; continue; }
        if (cells[i] !== 'shade') continue;
        let j = i;
        while (j < cells.length && cells[j] === 'shade') j++;
        if (exposure >= need && j - i >= need) return DAY_START + i * STEP;
        i = j - 1;
    }
    return null;
}

export function hints(i: HintInput): Msg[] {
    const {cells, aspect, tempC, snow24} = i;
    const exposure = cells.filter(exposed).length * STEP;
    const fresh = snow24 !== null && snow24 >= 5;
    if (exposure === 0) {
        if (cells.includes('flat')) return i.model ? [{key: 'sun.hint.flatAll'}] : [{key: 'sun.hint.flatAll'}, {key: 'sun.hint.firm'}];
        if (cells.length > 0 && cells.every(c => c === 'shade')) {
            const out: Msg[] = [{key: 'sun.hint.shadeAll'}];
            if (i.forecast && !i.model) out.push({key: fresh ? 'sun.hint.powder' : 'sun.hint.hardCold'});
            return out;
        }
        return [];
    }
    const spanText = spans(cells).map(([a, b]) => `${hhmm(a)}–${hhmm(b)}`).join(', ');
    const out: Msg[] = [{key: 'sun.card.spans', params: {spans: spanText}}];
    if (!i.forecast || i.model) return out;

    const snow: Msg[] = [];
    if (tempC !== null) {
        const slushAt = tempC >= 3 ? exposureReached(cells, 120) : null;
        const softAt = tempC >= -2 && aspect !== null && aspect >= 135 && aspect <= 270 ? exposureReached(cells, 90) : null;
        if (slushAt !== null) snow.push({key: 'sun.hint.slush', params: {time: hhmm(slushAt)}});
        else if (softAt !== null) snow.push({key: 'sun.hint.soften', params: {time: hhmm(softAt)}});
        else if (tempC <= -6) snow.push({key: fresh ? 'sun.hint.tooColdFresh' : 'sun.hint.tooCold'});
        if (tempC <= 0) {
            const shadeStart = icyAfter(cells);
            if (shadeStart !== null) snow.push({key: 'sun.hint.icy', params: {time: hhmm(shadeStart + 60)}});
        }
    }
    if (fresh) {
        const upto = Math.min(Math.max(i.slot, 0), cells.length - 1);
        const shade = cells.slice(0, upto + 1).filter(c => c === 'shade').length;
        if (shade * 2 > upto + 1) snow.push({key: 'sun.hint.powder'});
    }
    return out.concat(snow.slice(0, 2));
}

export const minus = (n: number) => (n < 0 ? `−${-n}` : String(n));

export const forecastAge = (ageMs: number): Msg => {
    const hours = Math.round(ageMs / 3600_000);
    return hours <= 47 ? {key: 'sun.weather.age', params: {n: hours}}
        : {key: 'sun.weather.ageDays', params: {n: Math.round(ageMs / 86400_000)}};
};

/** What the weather line says, most important first (phones show about two lines): the forecast's age when it
 *  is over an hour old, no forecast or flat light, temperature, cloud, fresh snow, good light. The sky word is
 *  left out: the icon carries it. With the sun down (`dark`) nothing is said about the light. */
export function weatherLine(h: Hour | null, snow24: number | null, source: ForecastSource | 'loading', ageMs: number, dark = false): Msg[] {
    const out: Msg[] = [];
    if (source === 'loading') return [{key: 'sun.weather.loading'}];
    if (source === 'none' || !h) return [{key: 'sun.weather.noForecast'}];
    if (ageMs > 3600_000) out.push(forecastAge(ageMs));
    const c = h.cloud;
    if (!dark && c !== null && c > 80) out.push({key: 'sun.weather.flatLikely'});
    if (h.temp !== null) out.push({key: 'sun.weather.temp', params: {t: minus(Math.round(h.temp) || 0)}});
    if (c !== null) out.push({key: 'sun.weather.cloud', params: {n: Math.round(c)}});
    if (snow24 !== null && snow24 >= 5) out.push({key: 'sun.weather.fresh', params: {cm: Math.round(snow24 * 10) / 10}});
    if (!dark && c !== null && c < 50) out.push({key: 'sun.weather.goodLight'});
    return out;
}
