import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {RouteBody, type RouteBodyProps} from './RouteSheet'
import {STRINGS} from '../i18n'
import type {RouteResult} from '../route/graph'

const OK: RouteResult = {
    ok: true, total: 18 * 60, lifts: 2, steepest: 32,
    steps: [
        {kind: 'lift', name: 'Gamsleiten', time: 300, max: null, coords: [[12, 47], [12, 47.01]], startOffset: 0},
        {kind: 'ski', name: null, time: 420, max: 32, coords: [[12, 47.01], [12, 47]], startOffset: 300},
        {kind: 'walk', name: null, time: 120, max: null, coords: [[12, 47], [12.001, 47]], startOffset: 720},
        {kind: 'lift', name: null, time: 240, max: null, coords: [[12.001, 47], [12.001, 47.01]], startOffset: 840},
    ],
};
const noop = () => {};
const base: RouteBodyProps = {
    lang: 'en', from: {kind: 'location', at: [47, 12]}, to: [47.01, 12], mode: 'fastest', close: '16:00',
    result: OK, depart: new Date(2026, 11, 7, 14, 4, 0), closed: [], noLocation: false, loadFailed: false, loading: false,
    onPick: noop, onLocation: noop, onMode: noop, onClose: noop,
};
const html = (over: Partial<RouteBodyProps> = {}) => renderToStaticMarkup(<RouteBody {...base} {...over}/>);

describe('RouteBody', () => {
    it('shows the summary with minutes, lifts and arrival time', () => {
        expect(html()).toContain('18 min · 2 lifts · arrive 14:22');
    });
    it('shows the summary in Hungarian', () => {
        expect(html({lang: 'hu'})).toContain('18 perc · 2 felvonó · érkezés 14:22');
    });
    it('lists the steps with names, minutes, board times and steepness', () => {
        const h = html();
        expect(h).toContain('Gamsleiten');
        expect(h).toContain('board 14:04');
        expect(h).toContain('board 14:18');
        expect(h).toContain(STRINGS.en['route.ski']);
        expect(h).toContain('32%');
        expect(h).toContain(STRINGS.en['route.walk']);
        expect(h).toContain('>Lift<');
    });
    it('flags a boarding after closing and offers the route without lifts', () => {
        const h = html({closed: [3]});
        expect(h).toContain('after closing');
        expect(h).toContain('Route without lifts');
        expect(html()).not.toContain('Route without lifts');
    });
    it('does not offer the route without lifts when already without lifts', () => {
        expect(html({closed: [3], mode: 'nolifts'})).not.toContain('Route without lifts');
    });
    it.each([
        ['start-off-network', 'route.startOff'], ['end-off-network', 'route.endOff'], ['no-route', 'route.none'],
    ] as const)('says why for %s', (reason, key) => {
        expect(html({result: {ok: false, reason}})).toContain(STRINGS.en[key]);
    });
    it('offers Show fastest when an easier mode finds no way, not in fastest', () => {
        const none: RouteResult = {ok: false, reason: 'no-route'};
        expect(html({result: none, mode: 'blue'})).toContain('Show fastest');
        expect(html({result: none, mode: 'fastest'})).not.toContain('Show fastest');
    });
    it('shows the four mode chips with the chosen one pressed', () => {
        const h = html({mode: 'red'});
        for (const k of ['route.fastest', 'route.blue', 'route.red', 'route.nolifts'] as const) expect(h).toContain(STRINGS.en[k]);
        expect(h).toMatch(/aria-pressed="true"[^>]*>Red</);
        expect(h).not.toMatch(/aria-pressed="true"[^>]*>(Fastest|Blue|No lifts)</);
    });
    it('shows the lifts-close time and the From and To values', () => {
        const h = html({from: {kind: 'map', at: null}, to: null});
        expect(h).toContain('value="16:00"');
        expect(h.match(/Tap the map/g)).toHaveLength(2);
        expect(html()).toContain('My location');
    });
    it('shows the no-location message', () => {
        expect(html({noLocation: true})).toContain(STRINGS.en['route.noLocation']);
    });
    it('shows nothing under the inputs without a result', () => {
        expect(html({result: null})).not.toContain('<ol');
    });
});
