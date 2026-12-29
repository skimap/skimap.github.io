import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import Legend, {availableLayers, LayersSheet} from './Legend'
import {STRINGS} from '../i18n'
import {SWATCH_RING} from '../ui/StatTile'
import {CONTOUR_COLOR, CONTOUR_KEY_GROUND, FLAT_COLOR, FLAT_DASH_COLOR, SUN_COLORS, THIN_HATCH} from '../legend'

const noop = () => {};
const html = (p: {layer: 'piste' | 'heat' | 'sun'; hasHeat: boolean; hasSun?: boolean}) =>
    renderToStaticMarkup(<Legend {...p} onLayerChange={noop} onOpenLayers={noop}/>);

const screen = (innerWidth: number, innerHeight: number) =>
    vi.stubGlobal('window', {innerWidth, innerHeight, matchMedia: () => ({matches: innerWidth >= 640, addEventListener: noop, removeEventListener: noop})});

// No jsdom: a laptop's screen, where the panel renders open from the first render.
beforeEach(() => { screen(1440, 900); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('availableLayers', () => {
    it('lists piste always, heat and sun when present', () => {
        expect(availableLayers(false, false)).toEqual(['piste']);
        expect(availableLayers(true, false)).toEqual(['piste', 'heat']);
        expect(availableLayers(false, true)).toEqual(['piste', 'sun']);
        expect(availableLayers(true, true)).toEqual(['piste', 'heat', 'sun']);
    });
});

describe('Legend on a phone', () => {
    it('is a compact key bar that opens the layers sheet, with no sheet of its own', () => {
        vi.stubGlobal('window', {matchMedia: () => ({matches: false, addEventListener: noop, removeEventListener: noop})});
        const h = renderToStaticMarkup(<Legend layer="piste" hasHeat={false} onLayerChange={noop} onOpenLayers={noop}/>);
        expect(h).not.toContain('role="dialog"');
        expect(h).toContain(STRINGS.hu['layer.piste']);
        expect(h).toContain('h-11');
    });
});

describe('the key of the faint lifts and slopes', () => {
    const shown = (p: {faint: boolean; onFaint?: () => void}) => {
        const all = {layer: 'piste' as const, hasHeat: false, hasNames: true, onLayerChange: noop, ...p};
        return [renderToStaticMarkup(<Legend {...all} onOpenLayers={noop}/>), renderToStaticMarkup(<LayersSheet {...all} open onClose={noop}/>)]
            .map(h => h.includes(STRINGS.hu['legend.closed']));
    };
    it('shows as long as they are drawn faint', () => {
        expect(shown({faint: true, onFaint: noop})).toEqual([true, true]);
        expect(shown({faint: false, onFaint: noop})).toEqual([false, false]);
        expect(shown({faint: true})).toEqual([false, false]);
    });
});

describe('colour samples', () => {
    const rings = (h: string) => h.split(SWATCH_RING).length - 1;
    it('each of the eight steepness colours has a ring, in the sheet and in the laptop key', () => {
        expect(rings(renderToStaticMarkup(<LayersSheet open layer="piste" hasHeat={false} onLayerChange={noop} onClose={noop}/>))).toBe(8);
        expect(rings(html({layer: 'piste', hasHeat: false}))).toBe(8);
    });
    it('the sheet leaves a pixel at both ends of the bar, or its scrolling body would cut the outer rings off', () => {
        const h = renderToStaticMarkup(<LayersSheet open layer="piste" hasHeat={false} onLayerChange={noop} onClose={noop}/>);
        expect(h).toMatch(/class="grid grid-cols-8 [^"]*\bpx-px\b[^"]*"><div [^>]*class="shadow-/);
    });
    it('so do the small strips in the phone\'s key bar', () => {
        vi.stubGlobal('window', {matchMedia: () => ({matches: false, addEventListener: noop, removeEventListener: noop})});
        expect(rings(html({layer: 'piste', hasHeat: false}))).toBe(1);
        expect(rings(html({layer: 'sun', hasHeat: false, hasSun: true}))).toBe(4);
    });
});

describe('LayersSheet', () => {
    it('shows its title once, the switch and the key of the chosen layer', () => {
        const h = renderToStaticMarkup(<LayersSheet open layer="heat" hasHeat hasSun onLayerChange={noop} onClose={noop}/>);
        expect(h).toContain('role="dialog"');
        expect(h.match(/<h2/g)).toHaveLength(1);
        expect(h).toContain(STRINGS.hu['layers.title']);
        expect(h).toContain('role="radiogroup"');
        expect(h).toContain(STRINGS.hu['heat.rare']);
    });
});

describe('the key panel from 640 px', () => {
    const panel = (layer: 'piste' | 'heat' | 'sun' = 'piste') => renderToStaticMarkup(
        <Legend layer={layer} hasHeat hasSun hasSurface onLayerChange={noop} onOpenLayers={noop}/>);
    it('starts open on a laptop', () => {
        expect(panel()).toContain(STRINGS.hu['legend.tapSegment']);
        expect(panel()).toContain(`aria-label="${STRINGS.hu['legend.hide']}"`);
    });
    it.each([[844, 390], [768, 1024], [1280, 600]])('starts closed at %dx%d, with the colour strip in the button that opens it', (w, h) => {
        screen(w, h);
        const html = panel();
        expect(html).not.toContain(STRINGS.hu['legend.tapSegment']);
        const button = html.slice(html.indexOf(`<button type="button" aria-label="${STRINGS.hu['legend.show']}"`));
        expect(button).toMatch(/^<button[^>]*class="[^"]*\bmin-w-11 h-11\b[^>]*><span aria-hidden="true" class="[^"]*w-12 h-\[6px\]/);
    });
    it('shows the strip of the chosen layer', () => {
        screen(844, 390);
        expect(panel('sun').split(SWATCH_RING).length - 1).toBe(4);
    });
});

describe('Legend', () => {
    const sun = STRINGS.hu['layer.sun'];
    it('shows the Sun button only with sun data', () => {
        expect(html({layer: 'piste', hasHeat: true, hasSun: true})).toContain(`>${sun}</span></button>`);
        expect(html({layer: 'piste', hasHeat: true})).not.toContain(`>${sun}</span></button>`);
    });
    it('shows a switcher for sun alone, with 44 px buttons', () => {
        const h = html({layer: 'piste', hasHeat: false, hasSun: true});
        expect(h).toContain(`>${sun}</span></button>`);
        expect(h).toContain('min-h-[44px]');
    });
    it('shows no switcher with piste alone', () => {
        expect(html({layer: 'piste', hasHeat: false})).not.toContain('radiogroup');
    });
    it('names every light in the key of the sun layer', () => {
        const h = html({layer: 'sun', hasHeat: false, hasSun: true});
        for (const k of ['sun', 'dim', 'flat', 'shade'] as const) {
            expect(h).toContain(STRINGS.hu[`sun.light.${k}`]);
            expect(h).toContain(SUN_COLORS[k]);
        }
    });
});

describe('map-data keys use the fixed map colours, not appearance tokens', () => {
    const h = renderToStaticMarkup(<LayersSheet open layer="piste" hasHeat={false} hasSurface onLayerChange={noop} onClose={noop}/>);
    it('explains what a slope section shows', () => {
        for (const key of ['legend.contours', 'seg.flatArea', 'legend.thin', 'legend.tapSegment'] as const) expect(h).toContain(STRINGS.hu[key]);
    });
    it('draws the height line key with the map line colour on the map ground', () => {
        expect(h).toContain(`stroke="${CONTOUR_COLOR}"`);
        expect(h).toContain(CONTOUR_KEY_GROUND);
    });
    it('explains flat areas in the colours the map uses', () => {
        expect(h).toContain(STRINGS.hu['seg.flatArea']);
        expect(h).toContain(`stop-color="${FLAT_COLOR}"`);
        expect(h).toContain(`stroke="${FLAT_DASH_COLOR}"`);
    });
    it('draws the thin-data hatch as the map draws it', () => {
        expect(h).toContain(THIN_HATCH.replace(/&/g, '&amp;'));
        expect(h).not.toContain('var(--surface)');
    });
});

describe('piste key labels', () => {
    it('wrap instead of truncating', () => {
        const h = renderToStaticMarkup(<LayersSheet open layer="piste" hasHeat={false} onLayerChange={noop} onClose={noop}/>);
        const i = h.indexOf(STRINGS.hu['group.black']);
        expect(i).toBeGreaterThan(0);
        expect(h.slice(h.lastIndexOf('<span', i), i)).not.toContain('truncate');
        expect(h.slice(h.lastIndexOf('<span', i), i)).toContain('break-words');
    });
});

describe('name switches', () => {
    const names = {runs: true, lifts: false};
    const sheet = (layer: 'piste' | 'heat' | 'sun', hasNames = true) => renderToStaticMarkup(
        <LayersSheet open layer={layer} hasHeat hasSun hasNames={hasNames} names={names} onNames={noop} onLayerChange={noop} onClose={noop}/>);
    const panel = (layer: 'piste' | 'heat' | 'sun', hasNames = true) => renderToStaticMarkup(
        <Legend layer={layer} hasHeat hasSun hasNames={hasNames} names={names} onNames={noop} onLayerChange={noop} onOpenLayers={noop}/>);
    /** The label and state of each switch, in order. */
    const switches = (h: string) => [...h.matchAll(/role="switch" aria-checked="(\w+)".*?<span class="block[^"]*">([^<]+)</g)]
        .map(m => [m[2], m[1]]);
    const both = [[STRINGS.hu['names.runs'], 'true'], [STRINGS.hu['names.lifts'], 'false']];

    it('are in the sheet and the open panel, with their state, in the views that draw names', () => {
        for (const view of ['piste', 'sun'] as const) {
            expect(switches(sheet(view))).toEqual(both);
            expect(switches(panel(view))).toEqual(both);
        }
    });
    it('are not offered in the heat view or without the European archive', () => {
        for (const h of [sheet('heat'), panel('heat'), sheet('piste', false), panel('piste', false)]) {
            expect(h).not.toContain('role="switch"');
        }
    });
});

describe('the switch for the recordings', () => {
    const T = STRINGS.hu;
    const both = (p: Partial<Parameters<typeof LayersSheet>[0]>) => [
        renderToStaticMarkup(<LayersSheet open layer="piste" hasHeat hasSun hasSurface hasNames onLayerChange={noop} onClose={noop} {...p}/>),
        renderToStaticMarkup(<Legend layer="piste" hasHeat hasSun hasSurface hasNames onLayerChange={noop} onOpenLayers={noop} {...p}/>),
    ];
    it('is right under the colours on a phone, and beside the huts on a laptop, with its state', () => {
        for (const recorded of [true, false]) {
            const [sheet, panel] = both({recorded, hasHuts: true}).map(h =>
                [...h.matchAll(/role="switch" aria-checked="(\w+)".*?<span class="block[^"]*">([^<]+)</g)].map(m => [m[2], m[1]]));
            const mine = [T['layers.recorded'], String(recorded)];
            const others = [[T['names.runs'], 'true'], [T['names.lifts'], 'true'], [T['layers.huts'], 'true']];
            expect(sheet).toEqual([mine, ...others]);
            expect(panel).toEqual([...others, mine]);
        }
    });
    it('off, takes the keys of the recordings with it and does not say that nobody was there', () => {
        const recordings = ['lift', 'legend.contours', 'seg.flatArea', 'legend.thin', 'legend.estimated', 'legend.tapSegment'] as const;
        for (const h of both({recorded: false})) {
            for (const key of recordings) expect(h, key).not.toContain(`>${T[key]}<`);
            expect(h).toContain(T['legend.estimatedAll']);
        }
        for (const h of both({recorded: true})) expect(h).not.toContain(T['legend.estimatedAll']);
    });
    it('is offered only in the Steepness view of a build with sections and official runs', () => {
        for (const p of [{layer: 'sun'}, {layer: 'heat'}, {hasSurface: false}, {hasNames: false}] as const) {
            for (const h of both(p)) expect(h).not.toContain(T['layers.recorded']);
        }
    });
});
