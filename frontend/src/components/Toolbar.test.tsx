import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import Toolbar from './Toolbar'
import {STRINGS} from '../i18n'

const noop = () => {};
const base = {onDay: noop, onGroup: noop, onAccount: noop, onMore: noop, locate: <span data-testid="locate-slot"/>, signedIn: false, initial: null, sharing: null};
const html = (p: Partial<Parameters<typeof Toolbar>[0]> = {}) => renderToStaticMarkup(<Toolbar {...base} {...p}/>);

describe('Toolbar', () => {
    it('holds the day, group, location, more and account buttons, each labelled', () => {
        const h = html();
        for (const label of [STRINGS.hu['more.day'], STRINGS.hu['live.title'], STRINGS.hu['more.title'], STRINGS.hu['account.open']]) {
            expect(h).toContain(`aria-label="${label}"`);
        }
        expect(h).toContain('data-testid="locate-slot"');
    });
    it('has no layers button', () => {
        expect(html()).not.toContain('data-testid="layers"');
    });
    it('shows the green dot and the count while sharing', () => {
        const h = html({sharing: {count: 3}});
        expect(h).toContain('data-testid="toolbar-sharing-dot"');
        expect(h).toContain('bg-live');
        expect(h).toContain('>3<');
    });
    it('shows neither when not sharing', () => {
        const h = html();
        expect(h).not.toContain('toolbar-sharing-dot');
    });
    it('leaves out the day and group buttons when the site has none, and the account one without a day server', () => {
        const h = html({onDay: undefined, onGroup: undefined, onAccount: undefined});
        expect(h).not.toContain(`aria-label="${STRINGS.hu['more.day']}"`);
        expect(h).not.toContain(`aria-label="${STRINGS.hu['live.title']}"`);
        expect(h).not.toContain(`aria-label="${STRINGS.hu['account.open']}"`);
    });
    it('moves left by the offset a right panel needs', () => {
        expect(html({offset: 436})).toContain('right:436px');
        expect(html()).not.toContain('right:');
    });
    it('keeps its labels off the screen below 1024 px so it cannot overflow', () => {
        expect(html()).toContain('hidden lg:inline');
    });
});
