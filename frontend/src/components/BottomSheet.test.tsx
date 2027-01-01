import type {ReactNode} from 'react'
import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import BottomSheet from './BottomSheet'
import {LangProvider} from '../i18n'
import InfoSheet from './InfoSheet'
import {useBackClose} from './useBackClose'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}));

const noop = () => {};
const en = (node: ReactNode) => { vi.stubGlobal('navigator', {language: 'en'}); try { return renderToStaticMarkup(<LangProvider>{node}</LangProvider>); } finally { vi.unstubAllGlobals(); } };

describe('BottomSheet', () => {
    it('is as tall as 60% of the visible screen and clears the safe area', () => {
        const h = renderToStaticMarkup(<BottomSheet open onClose={noop} title="Route">x</BottomSheet>);
        expect(h).toContain('max-h-[60dvh]');
        expect(h).toContain('max-h-[60vh]');
        expect(h).toContain('pb-[calc(16px+env(safe-area-inset-bottom))]');
    });
    it('shows the title as an h2 and names the dialog with it', () => {
        const h = renderToStaticMarkup(<BottomSheet open onClose={noop} title="Route">x</BottomSheet>);
        expect(h).toMatch(/<h2[^>]*>Route<\/h2>/);
        expect(h).toContain('aria-label="Route"');
    });
    it('makes the heading focusable so a sheet can take focus on open', () => {
        const h = renderToStaticMarkup(<BottomSheet open onClose={noop} title="Route">x</BottomSheet>);
        expect(h).toMatch(/<h2[^>]*tabindex="-1"/);
    });
    it('memory does not change a closed sheet', () => {
        expect(renderToStaticMarkup(<BottomSheet open={false} memory="about" onClose={noop} title="Route">x</BottomSheet>)).toBe('');
    });
    it('closes with an X by default and has no Cancel', () => {
        const h = en(<BottomSheet open onClose={noop} title="Route">x</BottomSheet>);
        expect(h).toContain('aria-label="Close"');
        expect(h).not.toContain('Cancel');
    });
    it('a task sheet has a Cancel button and no X', () => {
        const h = en(<BottomSheet open kind="task" onClose={noop} title="Route">x</BottomSheet>);
        expect(h).toContain('Cancel');
        expect(h).not.toContain('aria-label="Close"');
    });
    it('a resizable sheet has a grabber and opens at medium', () => {
        const h = en(<BottomSheet open size="resizable" onClose={noop} title="Route">x</BottomSheet>);
        expect(h).toContain('aria-label="Resize"');
        expect(h).toContain('max-h-[50dvh]');
        const card = en(<BottomSheet open onClose={noop} title="Route">x</BottomSheet>);
        expect(card).not.toContain('aria-label="Resize"');
    });
    it('gives the grabber a press and a focus state', () => {
        const h = en(<BottomSheet open size="resizable" onClose={noop} title="Route">x</BottomSheet>);
        expect(h).toContain('group-active:bg-ink-2');
        expect(h).toContain('focus-visible:outline-accent');
    });
    it('centres a task header on its Cancel button', () => {
        const h = en(<BottomSheet open kind="task" onClose={noop} title="Route">x</BottomSheet>);
        expect(h).toContain('flex items-center gap-2');
    });
    it('lets a row in the body reach the screen edges without the body sliding sideways', () => {
        // A row with -mx-4 (the status chips over Your ski days) must fit in the scrolling box's own padding.
        const h = renderToStaticMarkup(<BottomSheet open onClose={noop} title="Route"><i>x</i></BottomSheet>);
        const body = h.match(/<div class="([^"]*overflow-y-auto[^"]*)"><i>/)?.[1].split(' ');
        expect(body).toEqual(expect.arrayContaining(['-mx-4', 'px-4']));
    });
    it('renders the footer after the body', () => {
        const h = renderToStaticMarkup(<BottomSheet open footer={<b>go</b>} onClose={noop} title="Route">body</BottomSheet>);
        expect(h.indexOf('go')).toBeGreaterThan(h.indexOf('body'));
    });
    it('renders nothing while closed', () => {
        expect(renderToStaticMarkup(<BottomSheet open={false} onClose={noop} title="Route">x</BottomSheet>)).toBe('');
    });
});

describe('BottomSheet lift', () => {
    it('subtracts the lift from the maximum height and pads for the safe area only when not lifted', () => {
        const h = renderToStaticMarkup(<BottomSheet open lift="200px" onClose={noop} title="Route">x</BottomSheet>);
        expect(h).toContain('--sheet-lift:200px');
        expect(h).toContain('max-h-[calc(68vh+env(safe-area-inset-bottom)-var(--sheet-lift))]');
        expect(h).toContain('max-h-[calc(68dvh+env(safe-area-inset-bottom)-var(--sheet-lift))]');
        expect(h).toContain('pb-4');
        expect(h).not.toContain('pb-[calc(16px+env(safe-area-inset-bottom))]');
        const plain = renderToStaticMarkup(<BottomSheet open onClose={noop} title="Route">x</BottomSheet>);
        expect(plain).toContain('pb-[calc(16px+env(safe-area-inset-bottom))]');
    });
});

describe('BottomSheet wide height', () => {
    it('keeps a tall sheet below the top bar from 640 px', () => {
        const h = renderToStaticMarkup(<BottomSheet open onClose={noop} title="T" size="resizable">x</BottomSheet>);
        expect(h).toContain('sm:max-h-[min(85vh,calc(100vh-10rem))]');
        expect(h).toContain('sm:supports-[height:1dvh]:max-h-[min(85dvh,calc(100dvh-10rem))]');
    });
});

describe('InfoSheet', () => {
    it('is a dialog with the about title', () => {
        const h = renderToStaticMarkup(<InfoSheet open onClose={noop}/>);
        expect(h).toContain('<section');
        expect(h).toContain('role="dialog"');
        expect(h).toContain('A siterkep.hu-ról');
    });
    it('credits the Open-Meteo forecast and the ETH tree heights, each with licence and link', () => {
        const h = renderToStaticMarkup(<InfoSheet open onClose={noop}/>);
        expect(h).toContain('Open-Meteo.com');
        expect(h).toContain('CC BY 4.0');
        expect(h).toContain('href="https://open-meteo.com/"');
        expect(h).toContain('ETH Z');
        expect(h).toContain('href="https://langnico.github.io/globalcanopyheight/"');
    });
    it('credits the sources of OpenSkiData, and says what the heights’ licence asks for, in both languages', () => {
        const hu = renderToStaticMarkup(<InfoSheet open onClose={noop}/>), eng = en(<InfoSheet open onClose={noop}/>);
        for (const h of [hu, eng]) for (const who of ['https://skimap.org/', 'https://whosonfirst.org/', 'https://mapterhorn.com/attribution']) expect(h).toContain(`href="${who}"`);
        expect(hu).toContain('nem vállalnak felelősséget a Copernicus WorldDEM-30');
        expect(eng).toContain('do not incur any liability for any use of the Copernicus WorldDEM-30');
    });
    it('opens the privacy notice in a new tab and uses no raw palette classes', () => {
        const h = renderToStaticMarkup(<InfoSheet open onClose={noop}/>);
        expect(h).toMatch(/href="adatvedelem\/"[^>]*target="_blank"[^>]*rel="noopener"|target="_blank"[^>]*rel="noopener"[^>]*href="adatvedelem\/"/);
        expect(h).not.toMatch(/text-gray-|text-blue-|bg-blue-/);
        expect(h).toContain('text-accent-text');
    });
    it('closes with the back button, like the other sheets', () => {
        const onClose = vi.fn();
        renderToStaticMarkup(<InfoSheet open onClose={onClose}/>);
        expect(useBackClose).toHaveBeenCalledWith(true, onClose);
    });
    it('a full sheet covers the phone screen with safe-area padding and a Done button', () => {
        const h = en(<BottomSheet open size="full" onClose={noop} title="Route">x</BottomSheet>);
        expect(h).toContain('inset-0');
        expect(h).toContain('pt-[env(safe-area-inset-top)]');
        expect(h).toContain('pb-[calc(16px+env(safe-area-inset-bottom))]');
        expect(h).toContain('>Done<');
        expect(h).not.toContain('max-h-[60dvh]');
        expect(h).not.toContain('aria-label="Resize"');
    });
    it('other sizes have no Done button', () => {
        expect(en(<BottomSheet open onClose={noop} title="Route">x</BottomSheet>)).not.toContain('>Done<');
    });
});
