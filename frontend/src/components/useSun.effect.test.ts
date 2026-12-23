import {beforeEach, describe, expect, it, vi} from 'vitest'
import {useSun} from './useSun'
import {FULL} from '../map/manifest.test'

// No DOM here: the hooks are run by hand, with slots that survive a render like React's.
const hooks = vi.hoisted(() => ({slots: [] as unknown[], at: 0, effects: [] as {run: () => void | (() => void)}[]}));
vi.mock('react', () => {
    const slot = <T>(make: () => T): T => {
        const i = hooks.at++;
        if (i >= hooks.slots.length) hooks.slots.push(make());
        return hooks.slots[i] as T;
    };
    return {
        useRef: (value: unknown) => slot(() => ({current: value})),
        useState: (value: unknown) => {
            const box = slot(() => ({v: typeof value === 'function' ? (value as () => unknown)() : value}));
            return [box.v, (next: unknown) => { box.v = typeof next === 'function' ? (next as (v: unknown) => unknown)(box.v) : next; }];
        },
        useCallback: (fn: unknown) => fn,
        useEffect: (run: () => void) => { hooks.effects.push({run}); },
    };
});
const info = {name: 'Berg', lat: 47, lon: 12, tz: 'Europe/Vienna'};
vi.mock('../sun/findSun', () => ({
    findSun: async () => ({dir: 'main', info, key: 'k', block: async () => ({info, stale: true})}),
}));
const loadForecast = vi.hoisted(() => vi.fn(async () => ({forecast: {fetchedAt: 1}, source: 'cache', ageMs: 0})));
vi.mock('../sun/forecast', async original => ({...await original<object>(), loadForecast}));

const map = {getCenter: () => ({lat: 47, lng: 12}), on: () => {}, off: () => {}};
const settle = () => new Promise(r => setTimeout(r, 5));

describe('useSun', () => {
    beforeEach(() => { hooks.slots.length = 0; });
    it('asks for the forecast again when the view comes back over a stale resort', async () => {
        hooks.at = 0;
        hooks.effects.length = 0;
        useSun({manifest: {...FULL, sun: 'v/1/sun.bin'}, map: map as never, active: true});
        const locate = hooks.effects[0];
        const off = locate.run() as () => void;
        await settle();
        expect(loadForecast).toHaveBeenCalledTimes(1);
        off();
        const again = locate.run() as () => void;
        await settle();
        expect(loadForecast).toHaveBeenCalledTimes(2);
        again();
    });
});
