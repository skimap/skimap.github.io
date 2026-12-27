import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import SunSheet from './SunSheet'
import type {SunModel} from './useSun'
import type {SunBlock} from '../sun/format'
import type {Forecast} from '../sun/forecast'
import {createSlotStore} from '../sun/slot'
import {edgeStrip} from '../sun/strip'
import {DIRS} from '../sun/light'
import {SUN_COLORS} from '../legend'
import {LangProvider} from '../i18n'

const YMD = '2026-01-15';
const INFO = {name: 'Kreischberg', lat: 47.2, lon: 12.7, elev: 1500, tz: 'Europe/Budapest', trees: false,
    bbox: [0, 0, 1, 1], spacing: 20, samples: 1, offset: 0, length: 0} as unknown as SunBlock['info'];

/** One sample whose skyline hides the sun in the east half of the sky: shade in the morning. */
function block(name: string | null, horizon: 'east' | 'open' = 'east'): SunBlock {
    const h = new Uint8Array(DIRS);
    if (horizon === 'east') h.fill(255, 0, DIRS / 2);
    return {info: INFO, edges: [{id: 7, name, start: 0, count: 1}], lon: new Float64Array([12.7]), lat: new Float64Array([47.2]),
        aspect: new Uint8Array([255]), horizon: h};
}
const hours = (cloud: (h: number) => number): Forecast => ({
    fetchedAt: 0,
    hours: Array.from({length: 24}, (_, h) => ({t: `${YMD}T${String(h).padStart(2, '0')}:00`, temp: -4, cloud: cloud(h), snow: 0})),
});
const MIXED = hours(h => (h === 13 ? 60 : h >= 14 ? 100 : 0));

const model = (b: SunBlock, o: Partial<SunModel> = {}): SunModel => ({
    available: true, resort: INFO, block: b, status: 'ready', slot: createSlotStore({ymd: YMD, minutes: 780}),
    setSlot: () => {}, now: () => {}, forecast: MIXED, source: 'network', ageMs: 0, edge: 0, selectEdge: () => {},
    ...o,
});
const html = (m: SunModel, open = true) => renderToStaticMarkup(
    <LangProvider><SunSheet model={m} open={open} onClose={() => {}} lang="en"/></LangProvider>);

const strip = (h: string) => {
    const s = h.slice(h.indexOf('data-testid="sun-strip"'));
    const open = s.indexOf('>') + 1;
    const cells = [...s.slice(open).matchAll(/<div style="([^"]*)"><\/div>/g)].map(m => m[1]);
    return cells;
};

describe('SunSheet', () => {
    it('has no marker on the strip for a time outside it', () => {
        const at = (minutes: number) => html(model(block('A'), {slot: createSlotStore({ymd: YMD, minutes})}));
        expect(at(1020)).toContain('sun-marker');
        expect(at(1364)).not.toContain('sun-marker');
        expect(at(1364)).toContain('sun-strip');
        expect(at(390)).not.toContain('sun-marker');
    });
    it('shows the run name once, as the sheet title', () => {
        const h = html(model(block('Hohe Wand')));
        expect(h.match(/<h2/g)).toHaveLength(1);
        expect(h).toContain('aria-label="Hohe Wand"');
    });
    it('draws 54 cells in the colours of the light states', () => {
        const m = model(block('Panorama'));
        const cells = strip(html(m));
        expect(cells).toHaveLength(54);
        const want = edgeStrip(m.block!, 0, YMD, MIXED);
        expect([...new Set(want)].sort()).toEqual(["dim", "flat", "shade", "sun"]);
        want.forEach((s, i) => expect(cells[i]).toContain(SUN_COLORS[s]));
    });
    it('puts the marker at the slider time', () => {
        const h = html(model(block('Panorama'), {}));
        expect(h).toContain('data-testid="sun-marker"');
        const left = ((780 - 480) / 540 * 100);
        expect(h).toMatch(new RegExp(`data-testid="sun-marker"[^>]*left:\\s*${left}%|left:\\s*${left}%[^>]*data-testid="sun-marker"`));
    });
    it('shows the name as text, escaped', () => {
        const h = html(model(block('<b>x</b>')));
        expect(h).toContain('&lt;b&gt;x&lt;/b&gt;');
        expect(h).not.toContain('<b>x</b>');
    });
    it('calls an unnamed run unnamed', () => {
        expect(html(model(block(null)))).toContain('Unnamed run');
    });
    it('has one disclaimer chosen by trees and forecast', () => {
        const text = (trees: boolean, forecast: Forecast | null) => {
            const h = html(model(block('A'), {resort: {...INFO, trees}, forecast}));
            return h.match(/Estimate from[^<]*/g);
        };
        expect(text(true, MIXED)).toEqual(['Estimate from terrain, trees and the forecast.']);
        expect(text(false, MIXED)).toEqual(['Estimate from terrain and the forecast, without trees.']);
        expect(text(true, null)).toEqual(['Estimate from terrain and trees, without a forecast.']);
        expect(text(false, null)).toEqual(['Estimate from terrain only.']);
        expect(html(model(block('A')))).not.toContain('Trees are not included.');
    });
    it('starts the hints with the spans line', () => {
        const h = html(model(block('A')));
        const list = h.slice(h.indexOf('<ul'));
        expect(list.indexOf('Sun ')).toBeGreaterThan(-1);
        expect(list.indexOf('Sun ')).toBeLessThan(list.indexOf('</li>'));
        expect(h).toContain('data-testid="sun-card"');
    });
    it('never draws gold in flat light', () => {
        const m = model(block('A', 'open'), {forecast: hours(() => 100)});
        const cells = strip(html(m));
        expect(cells).toHaveLength(54);
        for (const c of cells) {
            expect(c).not.toContain(SUN_COLORS.sun);
            expect(c).not.toContain(SUN_COLORS.dim);
        }
        expect(cells.some(c => c.includes(SUN_COLORS.flat))).toBe(true);
    });
    it('renders nothing while closed or without an edge', () => {
        expect(html(model(block('A')), false)).toBe('');
        expect(html(model(block('A'), {edge: null}))).toBe('');
    });
    it('places the hour ticks at their time on the strip', () => {
        const h = html(model(block('A')));
        const ticks = [...h.matchAll(/data-tick="(\d+)"[^>]*style="[^"]*left:([\d.]+)%/g)].map(m => [Number(m[1]), Number(m[2])]);
        expect(ticks.map(t => t[0])).toEqual([8, 10, 12, 14, 16, 17]);
        for (const [hour, left] of ticks) expect(left).toBeCloseTo((hour * 60 - 480) / 540 * 100, 5);
    });
    it('shows bullets on the hint list', () => {
        expect(html(model(block('A')))).toMatch(/<ul[^>]*list-disc/);
    });
    it('calls a blank name unnamed', () => {
        expect(html(model(block('   ')))).toContain('Unnamed run');
        expect(html(model(block('')))).toContain('Unnamed run');
    });
});
