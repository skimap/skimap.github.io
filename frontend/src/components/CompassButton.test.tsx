import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import CompassButton from './CompassButton'
import {STRINGS} from '../i18n'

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
