import type {ReactNode} from 'react'
import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import Modal from './Modal'
import {trapTarget} from './useWindowFocus'
import {LangProvider} from '../i18n'

vi.mock('../components/useBackClose', () => ({useBackClose: vi.fn()}));

const noop = () => {};
const en = (node: ReactNode) => { vi.stubGlobal('navigator', {language: 'en'}); try { return renderToStaticMarkup(<LangProvider>{node}</LangProvider>); } finally { vi.unstubAllGlobals(); } };

describe('Modal', () => {
    it('renders nothing when closed', () => {
        expect(en(<Modal open={false} onClose={noop} title="Account" testId="m">x</Modal>)).toBe('');
    });
    it('is a labelled modal dialog clamped to the viewport', () => {
        const h = en(<Modal open onClose={noop} title="Account" testId="m">body</Modal>);
        expect(h).toContain('role="dialog"');
        expect(h).toContain('aria-modal="true"');
        expect(h).toContain('aria-label="Account"');
        expect(h).toContain('data-testid="m"');
        expect(h).toContain('min(1200px, 100vw - 64px)');
        expect(h).toContain('min(800px, 100dvh - 64px)');
        expect(h).toContain('body');
    });
    it('has a scrim that closes and a labelled X', () => {
        const h = en(<Modal open onClose={noop} title="Account" testId="m">x</Modal>);
        expect(h).toContain('data-testid="m-scrim"');
        expect(h).toContain('aria-label="Close"');
    });
    it('renders no tab column without tabs', () => {
        expect(en(<Modal open onClose={noop} title="A" testId="m">x</Modal>)).not.toContain('role="tablist"');
    });
    it('renders a tab column with the active tab, a note, a group and a link tab', () => {
        const h = en(<Modal open onClose={noop} title="A" testId="m" activeTab="days" onTab={noop}
                            tabs={[{id: 'days', label: 'Days', note: {text: '3'}}, {id: 'plain', label: 'Plain'}, {id: 'warn', label: 'Limits', group: 'More', note: {text: 'Almost reached', tone: 'near', dot: true}}, {id: 'help', label: 'Help', group: 'More', href: 'https://example.com/h'}]}>x</Modal>);
        expect(h).toContain('role="tablist"');
        expect(h).toMatch(/<button[^>]*role="tab"[^>]*aria-selected="true"[^>]*>[\s\S]*Days/);
        expect(h).toMatch(/aria-selected="false"[^>]*>[\s\S]*Plain/);
        expect(h).toContain('data-testid="m-tab-days-note"');
        expect(h).toContain('>3<');
        expect(h).not.toContain('m-tab-plain-note');
        expect(h).toContain('aria-label="Almost reached"');
        expect(h.match(/>More</g)).toHaveLength(1);
        expect(h).toMatch(/<h3[^>]*>Days</);
        expect(h).toMatch(/<a[^>]*href="https:\/\/example.com\/h"[^>]*target="_blank"[^>]*rel="noopener"/);
    });
});

describe('trapTarget', () => {
    it('wraps Tab from the last to the first and Shift+Tab from the first to the last', () => {
        expect(trapTarget(2, 3, false)).toBe(0);
        expect(trapTarget(0, 3, true)).toBe(2);
    });
    it('leaves moves inside the window alone', () => {
        expect(trapTarget(1, 3, false)).toBeNull();
        expect(trapTarget(1, 3, true)).toBeNull();
    });
    it('pulls focus in from outside the window, and does nothing with nothing focusable', () => {
        expect(trapTarget(-1, 3, false)).toBe(0);
        expect(trapTarget(-1, 3, true)).toBe(2);
        expect(trapTarget(-1, 0, false)).toBeNull();
    });
});
