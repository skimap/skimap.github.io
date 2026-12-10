import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import BottomSheet from './BottomSheet'
import InfoSheet from './InfoSheet'
import {useBackClose} from './useBackClose'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}));

const noop = () => {};

describe('BottomSheet', () => {
    it('is as tall as 60% of the visible screen and clears the safe area', () => {
        const h = renderToStaticMarkup(<BottomSheet open onClose={noop}>x</BottomSheet>);
        expect(h).toContain('max-h-[60dvh]');
        expect(h).toContain('max-h-[60vh]');
        expect(h).toContain('pb-[calc(18px+env(safe-area-inset-bottom))]');
    });
    it('is taller with the tall prop', () => {
        const h = renderToStaticMarkup(<BottomSheet open tall onClose={noop}>x</BottomSheet>);
        expect(h).toContain('max-h-[85dvh]');
        expect(h).toContain('max-h-[85vh]');
        expect(h).not.toContain('max-h-[60dvh]');
    });
    it('renders nothing while closed', () => {
        expect(renderToStaticMarkup(<BottomSheet open={false} onClose={noop}>x</BottomSheet>)).toBe('');
    });
});

describe('BottomSheet lift', () => {
    it('subtracts the lift from the maximum height and keeps the safe area only when not lifted', () => {
        const h = renderToStaticMarkup(<BottomSheet open lift={200} onClose={noop}>x</BottomSheet>);
        expect(h).toContain('max-h-[calc(60vh-var(--sheet-lift))]');
        expect(h).toContain('max-h-[calc(60dvh-var(--sheet-lift))]');
        expect(h).toContain('pb-[18px]');
        const plain = renderToStaticMarkup(<BottomSheet open onClose={noop}>x</BottomSheet>);
        expect(plain).toContain('pb-[calc(18px+env(safe-area-inset-bottom))]');
    });
});

describe('InfoSheet', () => {
    it('is a dialog with the about title', () => {
        const h = renderToStaticMarkup(<InfoSheet open onClose={noop}/>);
        expect(h).toContain('<section');
        expect(h).toContain('role="dialog"');
        expect(h).toContain('A Sítérképről');
    });
    it('credits the Open-Meteo forecast and the ETH tree heights, each with licence and link', () => {
        const h = renderToStaticMarkup(<InfoSheet open onClose={noop}/>);
        expect(h).toContain('Open-Meteo.com');
        expect(h).toContain('CC BY 4.0');
        expect(h).toContain('href="https://open-meteo.com/"');
        expect(h).toContain('ETH Z');
        expect(h).toContain('href="https://langnico.github.io/globalcanopyheight/"');
    });
    it('closes with the back button, like the other sheets', () => {
        const onClose = vi.fn();
        renderToStaticMarkup(<InfoSheet open onClose={onClose}/>);
        expect(useBackClose).toHaveBeenCalledWith(true, onClose);
    });
});
