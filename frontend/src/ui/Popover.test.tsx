import type {ReactNode} from 'react'
import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import Popover, {popoverPosition, pressIsOutside} from './Popover'
import {LangProvider} from '../i18n'
import {useBackClose} from '../components/useBackClose'

vi.mock('../components/useBackClose', () => ({useBackClose: vi.fn()}));

const noop = () => {};
const en = (node: ReactNode) => { vi.stubGlobal('navigator', {language: 'en'}); try { return renderToStaticMarkup(<LangProvider>{node}</LangProvider>); } finally { vi.unstubAllGlobals(); } };
const rect = (x: number, y: number, w: number, h: number) => ({left: x, top: y, right: x + w, bottom: y + h, width: w, height: h});
const vp = {width: 1280, height: 800};

describe('popoverPosition', () => {
    it('sits under the anchor, left edges aligned, 8 px gap', () => {
        expect(popoverPosition(rect(100, 50, 40, 40), vp, 420)).toEqual({left: 100, top: 98});
    });
    it('clamps inside the right edge with a 8 px margin', () => {
        expect(popoverPosition(rect(1200, 50, 40, 40), vp, 420).left).toBe(1280 - 420 - 8);
    });
    it('clamps inside the left edge', () => {
        expect(popoverPosition(rect(-50, 50, 40, 40), vp, 420).left).toBe(8);
    });
    it('shrinks to fit a viewport narrower than the width', () => {
        expect(popoverPosition(rect(10, 50, 40, 40), {width: 300, height: 800}, 420).left).toBe(8);
    });
    it('clamps the top inside the viewport', () => {
        expect(popoverPosition(rect(100, 900, 40, 40), vp, 420).top).toBe(8);
    });
});

describe('Popover', () => {
    it('renders nothing when closed or without an anchor', () => {
        expect(en(<Popover open={false} anchor={rect(0, 0, 1, 1) as DOMRect} onClose={noop} title="Group">x</Popover>)).toBe('');
        expect(en(<Popover open anchor={null} onClose={noop} title="Group">x</Popover>)).toBe('');
    });
    it('is a labelled 420 px dialog with the title and a close button', () => {
        const h = en(<Popover open anchor={rect(100, 50, 40, 40) as DOMRect} onClose={noop} title="Group">body</Popover>);
        expect(h).toContain('role="dialog"');
        expect(h).toContain('aria-label="Group"');
        expect(h).toContain('width:420px');
        expect(h).toContain('left:100px');
        expect(h).toContain('top:98px');
        expect(h).toContain('body');
        expect(h).toContain('aria-label="Close"');
    });
    it('closes with the Back button while shown', () => {
        vi.mocked(useBackClose).mockClear();
        en(<Popover open anchor={rect(100, 50, 40, 40) as DOMRect} onClose={noop} title="Group">x</Popover>);
        expect(vi.mocked(useBackClose)).toHaveBeenCalledWith(true, noop);
    });
});

describe('pressIsOutside', () => {
    const inside = {contains: (n: unknown) => n === 'in'};
    const node = (id: string, onAnchor = false) => ({id, closest: (sel: string) => (onAnchor && sel === '[data-popover-anchor]' ? {} : null)}) as unknown as Node;
    it('is true for a press elsewhere', () => {
        expect(pressIsOutside(node('x'), {contains: () => false})).toBe(true);
    });
    it('is false inside the card', () => {
        expect(pressIsOutside('in' as unknown as Node, inside)).toBe(false);
    });
    it('is false on the anchor button, so its own click toggles instead of close-then-reopen', () => {
        expect(pressIsOutside(node('btn', true), {contains: () => false})).toBe(false);
    });
});
