import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import LinkSheet, {LinkBody, openPasted, type LinkBodyProps} from './LinkSheet'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}));

const noop = () => {};
const BASE: LinkBodyProps = {lang: 'en', text: '', canPaste: false, invalid: false, onText: noop, onPaste: noop, onGo: noop, onShareView: noop};
const html = (over: Partial<LinkBodyProps> = {}) => renderToStaticMarkup(<LinkBody {...BASE} {...over}/>);

afterEach(() => vi.unstubAllGlobals());

describe('LinkBody', () => {
    it('offers to share the view, and an input with Open', () => {
        const h = html();
        expect(h).toContain('Share this map spot');
        expect(h).toContain('Open a link');
        expect(h).toContain('Paste a link someone sent you');
        expect(h).toContain('max(16px,calc(var(--ts)*16px))');
        expect(h).toContain('>Open<');
    });
    it('has a Paste button only when the clipboard can be read', () => {
        expect(html()).not.toContain('>Paste<');
        expect(html({canPaste: true})).toContain('>Paste<');
    });
    it('keeps the Paste button out of the input label', () => {
        const h = html({canPaste: true});
        const label = h.match(/<label[\s\S]*?<\/label>/)?.[0] ?? '';
        expect(label).toContain('Open a link');
        expect(label).not.toContain('>Paste<');
        expect(h).toContain('>Paste<');
    });
    it('says an unrecognised link is not a siterkep.hu link, in both languages', () => {
        expect(html()).not.toContain('This is not a siterkep.hu link');
        expect(html({invalid: true})).toContain('This is not a siterkep.hu link');
        expect(html({invalid: true, lang: 'hu'})).toContain('Ez nem siterkep.hu link');
    });
});

describe('LinkBody reason', () => {
    it('says why Open is disabled while the field is empty, in both languages', () => {
        expect(html()).toContain('Paste a link first');
        expect(html({lang: 'hu'})).toContain('Először illessz be egy linket');
        expect(html({text: 'x'})).not.toContain('Paste a link first');
    });
    it('ties the reason to the disabled button', () => {
        const h = html();
        expect(h).toMatch(/<button[^>]*aria-describedby="link-need"[^>]*>Open</);
        expect(h).toMatch(/<p[^>]*id="link-need"[^>]*>Paste a link first/);
        expect(html({text: 'x'})).not.toContain('aria-describedby');
    });
});

describe('LinkSheet', () => {
    it('has no Paste button without navigator.clipboard.readText', () => {
        vi.stubGlobal('navigator', {language: 'en', clipboard: {}});
        const h = renderToStaticMarkup(<LangProvider><LinkSheet open onClose={noop} onShareView={noop} onOpen={noop}/></LangProvider>);
        expect(h).toContain('<input');
        expect(h).toContain('>Open<');
        expect(h).not.toContain('>Paste<');
    });
    it('shows its title once', () => {
        vi.stubGlobal('navigator', {language: 'en', clipboard: {}});
        const h = renderToStaticMarkup(<LangProvider><LinkSheet open onClose={noop} onShareView={noop} onOpen={noop}/></LangProvider>);
        expect(h.match(/<h2/g)).toHaveLength(1);
    });
});

describe('openPasted', () => {
    it('hands a recognised link over and reports success', () => {
        const onOpen = vi.fn();
        expect(openPasted('  #15/47.2/12.69 ', onOpen)).toBe(true);
        expect(onOpen).toHaveBeenCalledWith({kind: 'view', hash: '#15/47.2/12.69'});
    });
    it('opens nothing for unrecognised text', () => {
        const onOpen = vi.fn();
        expect(openPasted('hello', onOpen)).toBe(false);
        expect(onOpen).not.toHaveBeenCalled();
    });
});
