import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import MeetSetCard, {MeetSetAction, MeetSetBody} from './MeetSetCard'
import {LangProvider, STRINGS} from '../i18n'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}));

const noop = () => {};
const html = (over: Partial<Parameters<typeof MeetSetBody>[0]> = {}) =>
    renderToStaticMarkup(<MeetSetBody lang="en" label="" onLabel={noop} {...over}/>);
const action = (over: Partial<Parameters<typeof MeetSetAction>[0]> = {}) =>
    renderToStaticMarkup(<MeetSetAction lang="en" onSet={noop} {...over}/>);
const card = () => {
    vi.stubGlobal('navigator', {language: 'en'});
    try { return renderToStaticMarkup(<LangProvider><MeetSetCard open label="" onLabel={noop} onSet={noop} onCancel={noop}/></LangProvider>); } finally { vi.unstubAllGlobals(); }
};

describe('MeetSetBody', () => {
    it('has a 40 character label field, Set in the footer and one Cancel in the header', () => {
        const h = html();
        expect(h).toContain('maxLength="40"');
        expect(h).toContain('placeholder="Where? (e.g. Gipfelbahn top)"');
        expect(h).toContain('max(16px,calc(var(--ts)*16px))');
        const c = card();
        expect(c).toContain('>Set meeting point<');
        expect(c.match(/>Cancel</g)).toHaveLength(1);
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
        expect(html({lang: 'hu'})).toContain('placeholder="Hol? (pl. Gipfelbahn teteje)"');
        const h = action({lang: 'hu'});
        expect(h).toContain(`>${STRINGS.hu['meet.set']}<`);
        expect(h).toContain('>Találkozó kijelölése<');
    });
    it('shows a disabled working button while busy', () => {
        const h = action({busy: true});
        expect(h).toContain('Setting…');
        expect(h).not.toContain('>Set meeting point<');
        expect(h).toMatch(/<button[^>]*disabled[^>]*>Setting…/);
        expect(action({busy: true, lang: 'hu'})).toContain('Kijelölés…');
        expect(action()).not.toContain('disabled=""');
    });
});

describe('a suggested place', () => {
    const reach = [{id: 'b', name: 'Bence', seconds: 340}, {id: 'me', name: 'Anna', seconds: 20}];
    it('says when everybody could be there, and each of them', () => {
        const h = html({lang: 'hu', label: 'Gipfelbahn teteje', suggestion: {reach, without: []}});
        expect(h).toContain('Mindenki ≈6 perc alatt ott lehet');
        expect(h).toMatch(/Bence.*≈6 perc.*Anna.*≈1 perc/);
        expect(h).not.toContain('nélkül');
    });
    it('says who is not counted', () => {
        const h = html({suggestion: {reach, without: ['Cili', '<b>Dani</b>']}});
        expect(h).toContain('Without Cili, &lt;b&gt;Dani&lt;/b&gt;: not seen near a slope just now');
        expect(h).toContain('These 2 could be there in ≈6 min');
    });
    it('is not there for a place somebody chose', () => { expect(html()).not.toContain('≈'); });
});
