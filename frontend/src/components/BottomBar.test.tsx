import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import BottomBar from './BottomBar'
import {chromeLayout} from './chromeLayout'
import {STRINGS} from '../i18n'

const noop = () => {};
const base = {visible: true, onRoute: noop, onDay: noop, onGroup: noop, onMore: noop, sharingCount: null};
const html = (p: Partial<Parameters<typeof BottomBar>[0]> = {}) => renderToStaticMarkup(<BottomBar {...base} {...p}/>);

describe('BottomBar', () => {
    it('has the four tabs with their short labels', () => {
        const h = html();
        for (const k of ['bar.route', 'bar.day', 'bar.friends', 'more.title'] as const) expect(h).toContain(`>${STRINGS.hu[k]}<`);
    });
    it('is hidden when chromeLayout says so', () => {
        const open = chromeLayout({wide: false, top: null, route: 'open', sharing: false});
        expect(open.bottomBar).toBe(false);
        expect(html({visible: open.bottomBar})).toBe('');
        const closed = chromeLayout({wide: false, top: null, route: 'none', sharing: false});
        expect(html({visible: closed.bottomBar})).toContain('data-testid="bottom-bar"');
    });
    it('shows the dot and count on Friends while sharing', () => {
        const h = html({sharingCount: 2});
        expect(h).toContain('data-testid="bottom-sharing-dot"');
        expect(h).toContain('>2<');
        expect(html()).not.toContain('bottom-sharing-dot');
    });
    it('omits tabs the site does not have', () => {
        const h = html({onRoute: undefined, onDay: undefined, onGroup: undefined});
        expect(h).not.toContain('data-testid="bottom-route"');
        expect(h).not.toContain('data-testid="bottom-day"');
        expect(h).not.toContain('data-testid="bottom-group"');
        expect(h).toContain('data-testid="bottom-more"');
    });
    it('gives every tab a 44 px target in an equal share of the width', () => {
        const h = html();
        expect(h.match(/min-h-\[44px\]/g)?.length).toBe(4);
        expect(h.match(/flex-1 min-w-0/g)?.length).toBe(4);
    });
    it('keeps the short labels short enough for four tabs at 375 px', () => {
        // 375 / 4 = 93 px a tab, less 8 px padding; 13 px text is about 7 px a letter at its widest.
        for (const l of ['hu', 'en'] as const) {
            for (const k of ['bar.route', 'bar.day', 'bar.friends', 'more.title'] as const) expect(STRINGS[l][k].length).toBeLessThanOrEqual(9);
        }
    });
    it('sits above the home indicator', () => {
        expect(html()).toContain('pb-[env(safe-area-inset-bottom)]');
    });
});
