import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import MoreSheet, {moreRows} from './MoreSheet'

describe('moreRows', () => {
    it('lists route only with routing', () => {
        expect(moreRows({routes: true, live: false})).toEqual(['route', 'offline', 'link', 'language', 'about']);
    });
    it('lists group only with a live server', () => {
        expect(moreRows({routes: false, live: true})).toEqual(['group', 'offline', 'link', 'language', 'about']);
        expect(moreRows({routes: false, live: false})).not.toContain('group');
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
