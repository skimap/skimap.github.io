import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import CompassButton from './CompassButton'
import {STRINGS} from '../i18n'

// No DOM library here: keep the click handler the button was given, and render the real button.
const tapped = vi.hoisted(() => ({onClick: () => {}}));
vi.mock('../ui/Button', async orig => {
    const real = await orig<typeof import('../ui/Button')>();
    return {...real, IconButton: (p: Parameters<typeof real.IconButton>[0]) => {
        tapped.onClick = p.onClick!;
        return real.IconButton(p);
    }};
});

const at = (bearing: number) => renderToStaticMarkup(
    <CompassButton map={{getBearing: () => bearing, on: vi.fn(), off: vi.fn()} as never}/>);

describe('CompassButton', () => {
    it('is hidden while the map faces north', () => {
        expect(at(0)).toBe('');
        expect(at(0.4)).toBe('');
        expect(renderToStaticMarkup(<CompassButton map={null}/>)).toBe('');
    });
    it('shows on a turned map with a 44 px target, the needle pointing north', () => {
        const h = at(30);
        expect(h).toContain('data-testid="compass"');
        expect(h).toContain(`aria-label="${STRINGS.hu['compass.north']}"`);
        expect(h).toContain('w-11 h-11');
        expect(h).toContain('rotate(-30deg)');
    });
    it('has both labels', () => {
        expect([STRINGS.en['compass.north'], STRINGS.hu['compass.north']]).toEqual(['North up', 'Észak felül']);
    });
});

describe('a tap on the compass', () => {
    afterEach(() => vi.unstubAllGlobals());
    const tap = (reduced: boolean) => {
        const matchMedia = vi.fn((q: string) => ({matches: reduced && q === '(prefers-reduced-motion: reduce)'}));
        vi.stubGlobal('window', {matchMedia});
        const map = {getBearing: () => 30, on: vi.fn(), off: vi.fn(), easeTo: vi.fn()};
        renderToStaticMarkup(<CompassButton map={map as never}/>);
        tapped.onClick();
        return map.easeTo.mock.calls[0][0] as {bearing: number; duration: number};
    };
    it('eases to north', () => expect(tap(false)).toEqual({bearing: 0, duration: 300}));
    it('turns at once with reduced motion', () => expect(tap(true)).toEqual({bearing: 0, duration: 0}));
});
