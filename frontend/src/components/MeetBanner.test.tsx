import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import MeetBanner from './MeetBanner'
import type {STRINGS} from '../i18n'

// English, whatever the language the app starts in.
vi.mock('../i18n', async orig => {
    const m = await orig<typeof import('../i18n')>();
    return {...m, useLang: () => ({lang: 'en', t: (k: keyof typeof STRINGS.en) => m.STRINGS.en[k]})};
});

const noop = () => {};
const html = (banner: Parameters<typeof MeetBanner>[0]['banner'], onRoute?: () => void) =>
    renderToStaticMarkup(<MeetBanner banner={banner} onRoute={onRoute} onDismiss={noop}/>);

describe('MeetBanner', () => {
    it('says who set the point and where', () => {
        const h = html({kind: 'set', name: 'Anna', label: 'Gipfelbahn top'});
        expect(h).toContain('Anna set a meeting point: Gipfelbahn top');
        expect(h).toContain('data-testid="meet-banner"');
        expect(h).toContain('role="status"');
    });
    it('says the point moved', () => {
        expect(html({kind: 'moved', name: 'Anna', label: 'x'})).toContain('Meeting point moved');
    });
    it('falls back to a generic label', () => {
        expect(html({kind: 'set', name: 'Anna', label: ''})).toContain('Anna set a meeting point: Meeting point');
    });
    it('asks for a way where somebody wants to split up, and does not offer the plain route then', () => {
        const h = renderToStaticMarkup(<MeetBanner banner={{kind: 'split', name: 'Anna', label: 'Seilbahn bottom'}} onRoute={noop} onChoose={noop} onDismiss={noop}/>);
        expect(h).toContain('Anna: split up, meet at Seilbahn bottom');
        expect(h).toContain('Choose a way');
        expect(h).not.toContain('Route me there');
    });
    it('offers routing only when it can, and always a close button', () => {
        const b = {kind: 'set' as const, name: 'Anna', label: 'x'};
        expect(html(b)).not.toContain('Route me there');
        expect(html(b, noop)).toContain('Route me there');
        expect(html(b)).toContain('aria-label="Close"');
    });
    it('escapes names and labels', () => {
        const h = html({kind: 'set', name: '<img src=x>', label: '<img src=y>'});
        expect(h).toContain('&lt;img');
        expect(h).not.toContain('<img');
    });
});

describe('MeetBanner layout', () => {
    it('puts the text on its own full-width row, wrapped to three lines (a 40 character place name at large text), and the actions on a second row', () => {
        const h = html({kind: 'set', name: 'Anna', label: 'x'}, noop);
        const text = h.slice(h.indexOf('<span data-testid="meet-banner-text"'), h.indexOf('</span>'));
        expect(text).toContain('w-full min-w-0');
        expect(text).toContain('line-clamp-3');
        const actions = h.slice(h.indexOf('</span>'));
        expect(actions).toContain('Route me there');
        expect(actions).toContain('aria-label="Close"');
        expect(text).not.toContain('Route me there');
    });
    it('keeps one padding on the route button', () => {
        const h = html({kind: 'set', name: 'Anna', label: 'x'}, noop);
        const btn = h.slice(h.indexOf('<button'), h.indexOf('</button>'));
        expect(btn).toContain('shrink-0');
        expect(btn.match(/\bpx-\d/g)).toHaveLength(1);
    });
});
