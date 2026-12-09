import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import MeetBanner, {bannerTop} from './MeetBanner'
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

describe('bannerTop', () => {
    it('sits one row lower under the offline chip, clear of the safe area, on both widths', () => {
        const a = bannerTop(false), b = bannerTop(true);
        expect(a).not.toBe(b);
        for (const c of [a, b]) {
            expect(c).toContain('env(safe-area-inset-top)');
            expect(c).toContain('sm:');
        }
    });
});
