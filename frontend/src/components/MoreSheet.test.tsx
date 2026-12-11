import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import MoreSheet, {moreRows, offlineRowValue} from './MoreSheet'
import {STRINGS} from '../i18n'
import {FlagIcon} from '../ui/icons'

describe('moreRows', () => {
    it('lists route only with routing', () => {
        expect(moreRows({routes: true, live: false})).toEqual(['route', 'offline', 'link', 'language', 'about']);
    });
    it('lists group only with a live server', () => {
        expect(moreRows({routes: false, live: true})).toEqual(['group', 'offline', 'link', 'language', 'about']);
        expect(moreRows({routes: false, live: false})).not.toContain('group');
    });
});

describe('moreRows owner', () => {
    it('lists reports after day only for an owner with day on', () => {
        expect(moreRows({routes: false, live: false, day: true, owner: true})).toEqual(['day', 'account', 'reports', 'offline', 'link', 'language', 'about']);
        expect(moreRows({routes: false, live: false, day: true, owner: false})).not.toContain('reports');
        expect(moreRows({routes: false, live: false, day: false, owner: true})).not.toContain('reports');
    });
    it('shows the count as the row value', () => {
        const h = renderToStaticMarkup(<MoreSheet open onClose={() => {}} rows={moreRows({routes: false, live: false, day: true, owner: true})} reportsValue="3" onRow={() => {}}/>);
        expect(h).toContain('data-testid="more-reports"');
        expect(h).toContain('>3<');
    });
    it('tells the Reports row from About by its icon', () => {
        const h = renderToStaticMarkup(<MoreSheet open onClose={() => {}} rows={['reports', 'about']} onRow={() => {}}/>);
        const icon = (id: string) => h.split(`data-testid="more-${id}"`)[1].match(/<svg.*?<\/svg>/s)![0];
        expect(icon('reports')).not.toBe(icon('about'));
        expect(icon('reports')).toBe(renderToStaticMarkup(<FlagIcon/>));
    });
    it('has no reports row for a visitor', () => {
        const h = renderToStaticMarkup(<MoreSheet open onClose={() => {}} rows={moreRows({routes: false, live: false, day: true})} onRow={() => {}}/>);
        expect(h).not.toContain('more-reports');
    });
});

describe('moreRows account', () => {
    it('offers Account to everyone once the day server is on, and never without it', () => {
        expect(moreRows({routes: false, live: false, day: true})).toEqual(['day', 'account', 'offline', 'link', 'language', 'about']);
        expect(moreRows({routes: false, live: false, day: false})).not.toContain('account');
    });
    it('shows the sign-in state beside Account', () => {
        const h = renderToStaticMarkup(<MoreSheet open onClose={() => {}} rows={['account']} accountValue="Signed in" onRow={() => {}}/>);
        expect(h).toContain('data-testid="more-account"');
        expect(h).toContain('>Signed in<');
    });
});

describe('MoreSheet', () => {
    it('renders a row per id under the More title', () => {
        const h = renderToStaticMarkup(<MoreSheet open onClose={() => {}} rows={moreRows({routes: true, live: true})} onRow={() => {}}/>);
        expect(h).toContain('data-testid="more-route"');
        expect(h).toContain('data-testid="more-group"');
        expect(h).toContain('Továbbiak');
    });
    it('has no group row without one', () => {
        const h = renderToStaticMarkup(<MoreSheet open onClose={() => {}} rows={moreRows({routes: true, live: false})} onRow={() => {}}/>);
        expect(h).not.toContain('more-group');
    });
});

describe('offlineRowValue', () => {
    const t = (k: 'more.notSaved' | 'more.savedMb') => STRINGS.en[k];
    it('says Not saved when nothing is saved', () => {
        expect(offlineRowValue([], t)).toBe('Not saved');
    });
    it('shows the saved size in MB, at least 1', () => {
        expect(offlineRowValue([{bytes: 120e6}, {bytes: 30.4e6}], t)).toBe('150 MB');
        expect(offlineRowValue([{bytes: 1000}], t)).toBe('1 MB');
    });
});
