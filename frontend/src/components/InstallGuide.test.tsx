import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {type Lang, STRINGS} from '../i18n'
import {InstallGuideRow} from './InstallGuide'

const html = (open: boolean, lang: Lang = 'en') =>
    renderToStaticMarkup(<InstallGuideRow open={open} onOpen={() => {}} t={k => STRINGS[lang][k]}/>);

describe('InstallGuideRow', () => {
    it('closed: the reason and the title, no steps', () => {
        const h = html(false);
        expect(h).toContain('less likely to delete your saved maps');
        expect(h).toContain('Install on iPhone or iPad');
        expect(h).toContain('aria-expanded="false"');
        expect(h).not.toContain('<li');
    });
    it('open: five steps in order, then that saved maps do not move', () => {
        const h = html(true);
        expect(h).toContain('aria-expanded="true"');
        expect(h.match(/<li/g)).toHaveLength(5);
        const at = ['in Safari', 'then Share', 'Add to Home Screen', 'Open as Web App', 'from the new icon', 'do not move to the installed app'].map(s => h.indexOf(s));
        expect(at[0]).toBeGreaterThan(0);
        expect(at).toEqual([...at].sort((a, b) => a - b));
    });
    it('speaks Hungarian', () => {
        const h = html(true, 'hu');
        expect(h).toContain('Telepítés iPhone-ra vagy iPadre');
        expect(h).toContain('Főképernyőhöz adás');
    });
});
