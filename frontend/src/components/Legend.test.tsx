import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import Legend, {availableLayers} from './Legend'
import {STRINGS} from '../i18n'
import {SUN_COLORS} from '../legend'

const noop = () => {};
const html = (p: {layer: 'piste' | 'heat' | 'sun'; hasHeat: boolean; hasSun?: boolean}) =>
    renderToStaticMarkup(<Legend {...p} onLayerChange={noop}/>);

// No jsdom: a wide screen, where the panel renders open from the first render.
beforeEach(() => { vi.stubGlobal('window', {matchMedia: () => ({matches: true, addEventListener: noop, removeEventListener: noop})}); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('availableLayers', () => {
    it('lists piste always, heat and sun when present', () => {
        expect(availableLayers(false, false)).toEqual(['piste']);
        expect(availableLayers(true, false)).toEqual(['piste', 'heat']);
        expect(availableLayers(false, true)).toEqual(['piste', 'sun']);
        expect(availableLayers(true, true)).toEqual(['piste', 'heat', 'sun']);
    });
});

describe('Legend phone sheet', () => {
    it('shows its title once, with the layer as the subtitle', () => {
        let calls = 0; // the first query is useWide (phone), the second the initial open state (open)
        vi.stubGlobal('window', {matchMedia: () => ({matches: calls++ > 0, addEventListener: noop, removeEventListener: noop})});
        const h = renderToStaticMarkup(<Legend layer="piste" hasHeat={false} onLayerChange={noop}/>);
        expect(h).toContain('role="dialog"');
        expect(h.match(/<h2/g)).toHaveLength(1);
    });
});

describe('Legend', () => {
    const sun = STRINGS.hu['layer.sun'];
    it('shows the Sun button only with sun data', () => {
        expect(html({layer: 'piste', hasHeat: true, hasSun: true})).toContain(`>${sun}</button>`);
        expect(html({layer: 'piste', hasHeat: true})).not.toContain(`>${sun}</button>`);
    });
    it('shows a switcher for sun alone, with 44 px buttons', () => {
        const h = html({layer: 'piste', hasHeat: false, hasSun: true});
        expect(h).toContain(`>${sun}</button>`);
        expect(h).toContain('min-h-[44px]');
    });
    it('shows no switcher with piste alone', () => {
        expect(html({layer: 'piste', hasHeat: false})).not.toContain('aria-pressed');
    });
    it('shows the three-swatch key in the sun layer', () => {
        const h = html({layer: 'sun', hasHeat: false, hasSun: true});
        for (const k of ['sun', 'flat', 'shade'] as const) {
            expect(h).toContain(STRINGS.hu[`sun.light.${k}`]);
            expect(h).toContain(SUN_COLORS[k]);
        }
        expect(h).not.toContain(SUN_COLORS.dim);
    });
});
