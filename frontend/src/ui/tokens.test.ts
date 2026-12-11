import {describe, expect, it} from 'vitest'
import {readProjectFile} from '../testSupport'
const css = readProjectFile('src/index.css')

/** The token values of one appearance, read from src/index.css. */
function tokens(dark: boolean): Record<string, string> {
    const light = css.slice(css.indexOf(':root {'), css.indexOf('@media (prefers-color-scheme: dark)'));
    const darkBlock = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'), css.indexOf('body {'));
    const out: Record<string, string> = {};
    for (const block of dark ? [light, darkBlock] : [light]) {
        for (const m of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/g)) out[m[1]] = m[2];
    }
    return out;
}
const lin = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (h: string) => { const n = parseInt(h.slice(1), 16); return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255); };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe.each([['light', false], ['dark', true]] as const)('%s tokens', (_name, dark) => {
    const t = tokens(dark);
    it('selected segment pill is visibly different from its track, and its label reads', () => {
        expect(t['segment-on']).toBeDefined();
        if (dark) expect(ratio(t['segment-on'], t['surface-2'])).toBeGreaterThanOrEqual(1.5);
        expect(ratio(t['ink'], t['segment-on'])).toBeGreaterThanOrEqual(4.5);
    });
    it('focus ring colour is at least 3:1 on surface and on grouped rows', () => {
        expect(ratio(t['accent-text'], t['surface'])).toBeGreaterThanOrEqual(3);
        expect(ratio(t['accent-text'], t['surface-2'])).toBeGreaterThanOrEqual(3);
    });
    it('map credit links (accent-text) read on the credits card (surface)', () => {
        expect(ratio(t['accent-text'], t['surface'])).toBeGreaterThanOrEqual(4.5);
    });
});

describe('credits card', () => {
    const card = css.slice(css.indexOf('.maplibregl-ctrl-attrib.maplibregl-compact-show {'));
    it('colours the links with accent-text and scales its text', () => {
        expect(css).toMatch(/compact-show a\s*\{[^}]*color:\s*var\(--accent-text\)/);
        expect(card).toContain('font-size: calc(var(--ts) * 12px)');
    });
    it('keeps the close button visible in dark', () => {
        const dark = css.slice(css.indexOf('@media (prefers-color-scheme: dark)', css.indexOf('compact-show')));
        expect(dark).toMatch(/attrib-button[^}]*filter:\s*invert\(1\)/);
    });
});
