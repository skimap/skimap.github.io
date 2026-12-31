import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import MoreSheet, {moreRows, offlineRowValue} from './MoreSheet'
import {STRINGS} from '../i18n'

describe('moreRows', () => {
    it('is only the way home where there are routes, link, offline, update, language, the tour, contact and about', () => {
        const rows = ['link', 'offline', 'update', 'language', 'tour', 'contact', 'about'];
        expect(moreRows({routes: true, live: true, day: true, owner: true})).toEqual(['home', ...rows]);
        expect(moreRows({routes: false, live: false})).toEqual(rows);
    });
});

describe('MoreSheet', () => {
    it('renders a row per id under the More title', () => {
        const h = renderToStaticMarkup(<MoreSheet open onClose={() => {}} rows={moreRows({routes: true, live: true})} onRow={() => {}}/>);
        for (const id of ['home', 'link', 'offline', 'update', 'language', 'tour', 'contact', 'about']) expect(h).toContain(`data-testid="more-${id}"`);
        expect(h).toContain('Menü');
    });
    it('has no route, day, group, account or reports rows any more', () => {
        const h = renderToStaticMarkup(<MoreSheet open onClose={() => {}} rows={moreRows({routes: true, live: true, day: true, owner: true})} onRow={() => {}}/>);
        for (const id of ['route', 'day', 'group', 'account', 'reports']) expect(h).not.toContain(`more-${id}`);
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
