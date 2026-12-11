import {describe, expect, it} from 'vitest'
import {readProjectFile} from '../testSupport'

/** iOS 26+ draws a frosted blur over the status bar of a Home Screen web app unless WebKit finds a
 * full-width, opaque, fixed element at the top centre to take the bar's colour from. With
 * apple-mobile-web-app-status-bar-style "black-translucent" the blur stays whatever the page does. */
describe('status bar', () => {
    const html = readProjectFile('index.html');
    const css = readProjectFile('src/index.css');
    const rule = css.slice(css.indexOf('.status-strip {'), css.indexOf('}', css.indexOf('.status-strip {')));

    it('does not ask iOS to draw the page under a translucent status bar', () => {
        expect(html).not.toContain('black-translucent');
        expect(html).toContain('viewport-fit=cover');
    });

    it('ships the colour strip in the HTML, before the app, so it is there on first paint', () => {
        const strip = html.indexOf('<div class="status-strip" aria-hidden="true"></div>');
        expect(strip).toBeGreaterThan(html.indexOf('<body>'));
        expect(strip).toBeLessThan(html.indexOf('<div id="root">'));
    });

    it('makes the strip a full-width fixed box over 10 px tall in the surface colour, painting nothing', () => {
        expect(rule).toMatch(/position:\s*fixed/);
        expect(rule).toMatch(/top:\s*0/);
        expect(rule).toMatch(/left:\s*0/);
        expect(rule).toMatch(/right:\s*0/);
        expect(rule).toMatch(/height:\s*11px/);
        expect(rule).toMatch(/background-color:\s*var\(--surface\)/);
        expect(rule).toMatch(/-webkit-background-clip:\s*text/);
        expect(rule).toMatch(/[^-]background-clip:\s*text/);
        expect(rule).toMatch(/pointer-events:\s*none/);
        expect(rule).toMatch(/z-index:\s*2147483647/);
        expect(rule).not.toMatch(/backdrop-filter|opacity|visibility/);
    });
});
