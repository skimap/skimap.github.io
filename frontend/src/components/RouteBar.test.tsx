import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import RouteBar from './RouteBar'
import {STRINGS} from '../i18n'
import type {RouteOk} from '../route/follow'

let lang: 'en' | 'hu' = 'en';
vi.mock('../i18n', async orig => ({
    ...await orig<typeof import('../i18n')>(),
    useLang: () => ({lang, t: (k: keyof typeof STRINGS.en) => STRINGS[lang][k]}),
}));

const OK: RouteOk = {
    ok: true, total: 18 * 60, lifts: 2, steepest: 32, steepestEst: false,
    steps: [
        {kind: 'lift', name: 'Gamsleiten', time: 300, grade: null, coords: [[12, 47], [12, 47.01]], startOffset: 0, est: false, run: -1, runGrade: null},
        {kind: 'ski', name: null, time: 420, grade: 32, coords: [[12, 47.01], [12, 47]], startOffset: 300, est: false, run: -1, runGrade: null},
        {kind: 'walk', name: null, time: 120, grade: null, coords: [[12, 47], [12.001, 47]], startOffset: 720, est: false, run: -1, runGrade: null},
        {kind: 'lift', name: null, time: 240, grade: null, coords: [[12.001, 47], [12.001, 47.01]], startOffset: 840, est: false, run: -1, runGrade: null},
    ],
};
const noop = () => {};
const html = (l: 'en' | 'hu' = 'en', bottom?: string) => {
    lang = l;
    return renderToStaticMarkup(<RouteBar route={OK} bottom={bottom} onOpen={noop} onClear={noop} onHeight={noop}/>);
};
const button = (h: string, id: string) => h.match(new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`))![0];

describe('RouteBar', () => {
    it('sits above the sun panel when given a bottom, and keeps its own place otherwise', () => {
        expect(html('en', '188px')).toMatch(/data-testid="route-bar"[^>]*style="bottom:188px"/);
        expect(html()).not.toContain('style=');
    });
    it('shows the duration and lifts without an arrival time that would go stale', () => {
        const h = html();
        expect(h).toContain('18 min · 2 lifts');
        expect(h).not.toContain('arrive');
    });
    it('shows the summary and the buttons in Hungarian', () => {
        const h = html('hu');
        expect(h).toContain('18 perc · 2 felvonó');
        expect(h).not.toContain('érkezés');
        expect(h).toContain('Megnyitás');
            });
    it('has Open and Clear buttons at least 44px tall', () => {
        const h = html();
        expect(h).toContain('>Open<');
        expect(button(h, 'route-bar-open')).toContain('min-h-[44px]');
        expect(button(h, 'route-bar-clear')).toContain('min-h-[44px]');
    });
    it('makes Clear a 44px square icon button named by aria-label and title', () => {
        const b = button(html(), 'route-bar-clear');
        expect(b).toContain('min-h-[44px]');
        expect(b).toContain('min-w-[44px]');
        expect(b).toContain('aria-label="Clear"');
        expect(b).toContain('title="Clear"');
        expect(html()).not.toContain('>Clear<');
        expect(button(html('hu'), 'route-bar-clear')).toContain('aria-label="Törlés"');
    });
    it('carries the full summary in a title', () => {
        expect(html()).toContain('title="18 min · 2 lifts"');
    });
    it('keeps the summary on one line', () => {
        expect(html()).toMatch(/<span[^>]*class="[^"]*truncate[^"]*"[^>]*>18 min/);
    });
    it('sits where the follow bar sits, in the live colours', () => {
        const h = html();
        expect(h).toContain('data-testid="route-bar"');
        expect(h).toMatch(/class="[^"]*left-2 right-2[^"]*"/);
        expect(h).toContain('z-[1050]');
        expect(h).toContain('bg-live text-on-live');
    });
});
