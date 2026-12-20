import type {ReactNode} from 'react'
import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import SidePanel from './SidePanel'
import {useBackClose} from '../components/useBackClose'
import {LangProvider} from '../i18n'

vi.mock('../components/useBackClose', () => ({useBackClose: vi.fn()}));

const noop = () => {};
const en = (node: ReactNode) => { vi.stubGlobal('navigator', {language: 'en'}); try { return renderToStaticMarkup(<LangProvider>{node}</LangProvider>); } finally { vi.unstubAllGlobals(); } };

describe('SidePanel', () => {
    it('renders nothing when closed', () => {
        expect(en(<SidePanel open={false} side="left" title="Route" onClose={noop}>x</SidePanel>)).toBe('');
    });
    it('is a 420 px full-height labelled panel under the safe area', () => {
        const h = en(<SidePanel open side="left" title="Route" onClose={noop}>body</SidePanel>);
        expect(h).toContain('role="dialog"');
        expect(h).toContain('aria-label="Route"');
        expect(h).toContain('width:420px');
        expect(h).toContain('top-[env(safe-area-inset-top)]');
        expect(h).toContain('bottom-0');
        expect(h).toContain('overflow-y-auto');
        expect(h).toContain('body');
        expect(h).toContain('aria-label="Close"');
    });
    it('sits on the chosen side', () => {
        expect(en(<SidePanel open side="left" title="R" onClose={noop}>x</SidePanel>)).toContain('left-0');
        const r = en(<SidePanel open side="right" title="R" onClose={noop}>x</SidePanel>);
        expect(r).toContain('right-0');
        expect(r).not.toContain('left-0');
    });
    it('pins the footer outside the scrolling body', () => {
        const h = en(<SidePanel open side="left" title="R" onClose={noop} footer={<b>foot</b>}>body</SidePanel>);
        expect(h.indexOf('body')).toBeLessThan(h.indexOf('foot'));
    });
    it('takes a narrower width', () => {
        expect(en(<SidePanel open side="left" title="R" onClose={noop} width={312}>x</SidePanel>)).toContain('width:312px');
    });
    it('keeps the footer clear of the bottom safe area', () => {
        expect(en(<SidePanel open side="left" title="R" onClose={noop} footer={<b>f</b>}>x</SidePanel>)).toContain('env(safe-area-inset-bottom)');
    });
    it('holds the back-button entry while open, unless `back` says another window has it', () => {
        const calls = () => vi.mocked(useBackClose).mock.calls.slice(-1)[0];
        en(<SidePanel open side="left" title="R" onClose={noop}>x</SidePanel>);
        expect(calls()[0]).toBe(true);
        en(<SidePanel open side="left" title="R" onClose={noop} back={false}>x</SidePanel>);
        expect(calls()[0]).toBe(false);
        en(<SidePanel open={false} side="left" title="R" onClose={noop}>x</SidePanel>);
        expect(calls()[0]).toBe(false);
    });
    it('Back and Esc call onBack when given, the close button always onClose', () => {
        const onBack = () => 'stay' as const;
        en(<SidePanel open side="right" title="R" onClose={noop} onBack={onBack}>x</SidePanel>);
        expect(vi.mocked(useBackClose).mock.calls.slice(-1)[0][1]).toBe(onBack);
    });
    it('shows extra header actions before the close button', () => {
        const h = en(<SidePanel open side="right" title="R" onClose={noop} actions={<i>dock</i>}>x</SidePanel>);
        expect(h.indexOf('dock')).toBeGreaterThan(-1);
        expect(h.indexOf('dock')).toBeLessThan(h.indexOf('aria-label="Close"'));
    });
});
