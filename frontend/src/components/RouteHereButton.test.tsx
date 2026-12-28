import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import RouteHereButton, {cardFooter} from './RouteHereButton'
import DescentSheet from './DescentSheet'
import EstimateSheet from './EstimateSheet'
import SegmentSheet from './SegmentSheet'
import HutSheet from './HutSheet'
import type {Hut} from '../map/huts'
import {readProjectFile} from '../testSupport'
import type {Estimate} from '../map/estimate'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}));
afterEach(() => vi.unstubAllGlobals());

const E: Estimate = {id: 'r1', name: 'Hang', diff: null, avg: 20, max: 30, len: 900, drop: 200};
const noop = () => {};

describe('RouteHereButton', () => {
    it('is the main button, as wide as the card', () => {
        const h = renderToStaticMarkup(<RouteHereButton onRouteHere={noop}/>);
        expect(h).toMatch(/bg-accent[^>]*w-full[^>]*>Útvonal ide</);
    });
    it('is not there without a way to route', () => {
        expect(renderToStaticMarkup(<RouteHereButton/>)).toBe('');
    });
});

describe('the place of a card, while a route is planned', () => {
    it('can be a stop or be avoided; a hut can only be a stop', () => {
        const slope = renderToStaticMarkup(<RouteHereButton onRouteHere={noop} place={{onStop: noop, onAvoid: noop}}/>);
        expect(slope).toContain('Megálló ide');
        expect(slope).toContain('Elkerülöm');
        const hut = renderToStaticMarkup(<HutSheet hut={{at: [47, 12], kind: 'r', name: 'Alm'} as Hut} onClose={noop} onRouteHere={noop} place={{onStop: noop}}/>);
        expect(hut).toContain('Megálló ide');
        expect(hut).not.toContain('Elkerülöm');
    });
    it('offers neither without a planned route', () => {
        expect(renderToStaticMarkup(<RouteHereButton onRouteHere={noop}/>)).not.toContain('Megálló ide');
    });
});

describe('cardFooter', () => {
    it('is there only for a card with its numbers, on a map with routes', () => {
        expect(renderToStaticMarkup(<>{cardFooter(true, noop)}</>)).toContain('Útvonal ide');
        expect(cardFooter(false, noop)).toBeUndefined();
        expect(cardFooter(true)).toBeUndefined();
        expect(cardFooter(false)).toBeUndefined();
    });
});

describe('the slope cards', () => {
    it('an estimated run offers the way there, and has no dead button or empty footer without routes', () => {
        expect(renderToStaticMarkup(<EstimateSheet estimate={E} onClose={noop} onRouteHere={noop}/>)).toContain('Útvonal ide');
        const bare = renderToStaticMarkup(<EstimateSheet estimate={E} onClose={noop}/>);
        expect(bare).not.toContain('Útvonal ide');
        expect(bare).not.toContain('border-t border-separator');
    });
    it('a card that is still loading its numbers has no button yet', () => {
        expect(renderToStaticMarkup(<SegmentSheet statsUrl="x" id="s1" onClose={noop} onRouteHere={noop}/>)).not.toContain('Útvonal ide');
        expect(renderToStaticMarkup(<DescentSheet statsUrl="x" id={1} onClose={noop} onRouteHere={noop}/>)).not.toContain('Útvonal ide');
    });
    it('each leads to its own tapped point, also when one card lies over another', () => {
        const src = readProjectFile('src/components/SkiMap.tsx');
        for (const [sheet, id] of [['DescentSheet', 'descent'], ['EstimateSheet', 'estimate'], ['SegmentSheet', 'segment']]) {
            expect(src).toMatch(new RegExp(`<${sheet}[^\\n]*onRouteHere=\\{routeHere\\('${id}'\\)\\}`));
        }
    });
});
