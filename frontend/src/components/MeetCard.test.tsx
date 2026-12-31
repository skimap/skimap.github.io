import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {MeetCard, etaText} from './MeetCard'
import type {Meet} from '../live/client'

const meet: Meet = {lat: 47, lon: 12, label: 'Gipfelbahn top', mode: 'fastest', noLifts: false, by: 'a', age: 0};
const noop = () => {};
const html = (over: Partial<Parameters<typeof MeetCard>[0]> = {}) => renderToStaticMarkup(
    <MeetCard lang="en" meet={meet} setterName="Anna" ago="5 min ago" everyoneMin={null} onClear={noop} {...over}/>);

describe('etaText', () => {
    it('words each kind in both languages', () => {
        expect(etaText({kind: 'there'}, 'en')).toBe('there ✓');
        expect(etaText({kind: 'min', min: 6}, 'en')).toBe('6 min');
        expect(etaText({kind: 'min', min: 6}, 'hu')).toBe('6 perc');
        expect(etaText({kind: 'away', metres: 1234}, 'en')).toBe('1.2 km away');
        expect(etaText({kind: 'away', metres: 1234}, 'hu')).toBe('1,2 km-re');
        expect(etaText({kind: 'unknown'}, 'en')).toBe('');
    });
});

describe('MeetCard', () => {
    it('shows the label and who set it', () => {
        const h = html();
        expect(h).toContain('Gipfelbahn top');
        expect(h).toContain('Set by Anna · 5 min ago');
        expect(h).toContain('End meeting point');
    });
    it('shows the everyone line only with a number', () => {
        expect(html({everyoneMin: 9})).toContain('Everyone there in ~9 min');
        expect(html()).not.toContain('Everyone there');
    });
    it('offers routing only when it can', () => {
        expect(html()).not.toContain('Route me there');
        expect(html({onRouteMe: noop})).toContain('Route me there');
    });
    it('falls back to a generic label', () => {
        expect(html({meet: {...meet, label: ''}})).toContain('Meeting point');
    });
    it('escapes the label and the setter name', () => {
        const h = html({meet: {...meet, label: '<img src=x>'}, setterName: '<img src=y>'});
        expect(h).toContain('&lt;img');
        expect(h).not.toContain('<img');
    });
    it('is in Hungarian', () => {
        const h = html({lang: 'hu', onRouteMe: noop});
        expect(h).toContain('Útvonal oda');
        expect(h).toContain('Találkozó lezárása');
    });
    it('turns Clear into a confirm while confirming', () => {
        const h = html({confirming: true});
        expect(h).toContain('End meeting point for everyone?');
        expect(h).not.toContain('"End meeting point"');
        expect(html({confirming: true, onRouteMe: noop})).not.toContain('Route me there');
        expect(html({confirming: true, lang: 'hu'})).toContain('Lezárod a találkozót mindenkinek?');
        expect(html()).toMatch(/aria-label="End meeting point".*>End<\/span>/);
    });
});
