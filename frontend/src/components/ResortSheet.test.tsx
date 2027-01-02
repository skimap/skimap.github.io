import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider, STRINGS} from '../i18n'
import type {MissingRun, Resort, ResortRun} from '../resort/resorts'
import {ResortBody} from './ResortSheet'
import {ResortChip} from './StatusLine'

const run = (over: Partial<ResortRun> = {}): ResortRun =>
    ({name: '1 · Blaue', signed: 0, len: 400, avg: 23, max: 38, sections: 2, steeper: 0, rec: 3, at: 's1', c: [14.9, 47.7], ...over});
const resort = (runs: ResortRun[]): Resort =>
    ({id: 'h', slug: 'hochkar', name: 'Hochkar', box: [14.8, 47.6, 15, 47.8], recordings: 5, last: 2027, marked: 21, runs});
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

afterEach(() => vi.unstubAllGlobals());

describe('ResortBody', () => {
    it('blames nobody and claims no more than it knows', () => {
        for (const lang of ['hu', 'en'] as const) for (const [k, s] of Object.entries(STRINGS[lang])) {
            if (k.startsWith('resort.')) expect(s).not.toMatch(/hivatalos|pontos|biztonság|official|exact|safe|wrong|rossz/i);
        }
    });
});

describe('the button to suggest a name', () => {
    const suggest = {token: null, onNeedSignIn: () => {}};
    const body = (over: Partial<Resort>, on = true) => (vi.stubGlobal('navigator', {language: 'en'}), renderToStaticMarkup(<LangProvider>
        <ResortBody resort={{...resort([run()]), recordings: 0, estimated: true, ...over}} onRun={() => {}} suggest={on ? suggest : undefined}/></LangProvider>));
    it('is there for an area without a name of its own, while the day server is on', () => {
        expect(body({name: '', near: 'Lipka', unnamed: [53, 17]})).toContain('Know its name? Suggest it');
        expect(body({name: 'Skilift Halblech', unnamed: [47, 10]})).toContain('suggest-open');
        expect(body({name: 'Vogel'})).not.toContain('suggest-open');
        expect(body({name: '', unnamed: [53, 17]}, false)).not.toContain('suggest-open');
    });
});

describe('the picture of the slopes that are still missing', () => {
    const gone = (n: number): MissingRun[] => Array.from({length: n}, (_, i) => ({name: `${i + 1}a`, signed: 1, c: [14.9, 47.7]}));
    const body = (missing: MissingRun[] | undefined, lang = 'hu', picture = {url: null as string | null, busy: false, onMake: () => {}, onShare: () => {}}) => (vi.stubGlobal('navigator', {language: lang}),
        renderToStaticMarkup(<LangProvider><ResortBody resort={{...resort([run()]), missing}} onRun={() => {}} picture={picture}/></LangProvider>));
    it('is made with a tap, and seen before it is shared', () => {
        expect(text(body(gone(2)))).toContain('Kép a felvétel nélküli pályákról');
        expect(body(gone(2), 'hu', {url: null, busy: true, onMake: () => {}, onShare: () => {}})).toMatch(/<button[^>]*disabled[^>]*>Készül a kép…</);
        const h = body(gone(2), 'hu', {url: 'blob:x', busy: false, onMake: () => {}, onShare: () => {}});
        expect(h).toMatch(/<img[^>]*src="blob:x"[^>]*alt="Kép: Hochkar, 2 pálya még hiányzik"/);
        expect(text(h)).toContain('Kép megosztása');
        expect(text(h)).not.toContain('Kép a felvétel');
    });
    it('is not offered where none is missing, or the map does not say', () => {
        for (const m of [[], undefined]) expect(text(body(m))).not.toContain('Kép a');
    });
});

describe('ResortChip', () => {
    const chip = (name: string) => {
        vi.stubGlobal('navigator', {language: 'hu'});
        return renderToStaticMarkup(<LangProvider><ResortChip resort={{...resort([run(), run()]), name}} onClick={() => {}} onClose={() => {}}/></LangProvider>);
    };
    it('names the area and how many runs were measured', () => {
        const h = chip('Hochkar');
        expect(text(h)).toMatch(/Hochkar\s*2 mért pálya/);
        expect(h.match(/min-h-\[44px\]/g)).toHaveLength(2); // the line and its X
        expect(h).toContain('aria-label="Bezárás"');
    });
    it('cuts a long name short, never the count, and writes one language of it', () => {
        const h = chip('Val Gardena, Gröden, Gherdëina');
        expect(text(h)).toMatch(/Val Gardena\s*2 mért pálya/);
        expect(h).toMatch(/truncate[^>]*>Val Gardena</);
    });
});

describe('a ski area nobody has recorded', () => {
    const place = (over: Partial<Resort> = {}): Resort => ({...resort([run({sections: 0, rec: 0, drop: 80}), run({name: '', signed: null, sections: 0, rec: 0, at: 'r2'})]),
        recordings: 0, last: undefined, estimated: true, ...over} as Resort);
    const body = (lang: 'hu' | 'en', p: Resort) => (vi.stubGlobal('navigator', {language: lang}),
        text(renderToStaticMarkup(<LangProvider><ResortBody resort={p} onRun={() => {}}/></LangProvider>)));
    it('says that its numbers are estimates', () => {
        const h = body('en', place());
        expect(h).toContain('Estimated steepness of 2 runs');
        expect(h).toContain('There are not enough recorded ski days here yet');
        expect(h).not.toMatch(/recordings|steeper than marked/);
    });
    it('has a line at the top with its name, or with its town', () => {
        const chip = (p: Resort) => text(renderToStaticMarkup(<LangProvider><ResortChip resort={p} onClick={() => {}} onClose={() => {}}/></LangProvider>));
        vi.stubGlobal('navigator', {language: 'en'});
        expect(chip(place())).toContain('Hochkar 2 runs, estimated steepness');
        expect(chip(place({name: '', near: 'Lipka'}))).toContain('Ski area near Lipka 2 runs, estimated steepness');
    });
});
