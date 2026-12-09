import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {MeetSetBody} from './MeetSetCard'
import {STRINGS} from '../i18n'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}));

const noop = () => {};
const html = (over: Partial<Parameters<typeof MeetSetBody>[0]> = {}) =>
    renderToStaticMarkup(<MeetSetBody lang="en" label="" onLabel={noop} onSet={noop} onCancel={noop} {...over}/>);

describe('MeetSetBody', () => {
    it('has a 40 character label field, Set and Cancel', () => {
        const h = html();
        expect(h).toContain('maxLength="40"');
        expect(h).toContain('placeholder="Where? (e.g. Gipfelbahn top)"');
        expect(h).toContain('>Set<');
        expect(h).toContain('>Cancel<');
        expect(h).toContain('text-[16px]');
    });
    it('shows the label it is given', () => {
        expect(html({label: 'Gipfelbahn top'})).toContain('value="Gipfelbahn top"');
    });
    it('escapes a label with markup', () => {
        const h = html({label: '<script>alert(1)</script>'});
        expect(h).toContain('&lt;script&gt;');
        expect(h).not.toContain('<script>');
    });
    it('speaks Hungarian', () => {
        const h = html({lang: 'hu'});
        expect(h).toContain('placeholder="Hol? (pl. Gipfelbahn teteje)"');
        expect(h).toContain(`>${STRINGS.hu['meet.set']}<`);
        expect(h).toContain('>Beállítás<');
    });
    it('shows a disabled working button while busy', () => {
        const h = html({busy: true});
        expect(h).toContain('Setting…');
        expect(h).not.toContain('>Set<');
        expect(h).toMatch(/<button[^>]*disabled[^>]*>Setting…/);
        expect(html({busy: true, lang: 'hu'})).toContain('Beállítás…');
        expect(html()).not.toContain('disabled=""');
    });
});
