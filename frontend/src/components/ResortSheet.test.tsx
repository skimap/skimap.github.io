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
const show = (lang: 'hu' | 'en', runs: ResortRun[]) => (vi.stubGlobal('navigator', {language: lang}),
    renderToStaticMarkup(<LangProvider><ResortBody resort={resort(runs)} onRun={() => {}}/></LangProvider>));
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

afterEach(() => vi.unstubAllGlobals());

describe('ResortBody', () => {
    it('says what has been recorded, of how much, and since when', () => {
        const h = text(show('hu', [run(), run({name: '2', signed: 1, steeper: 1}), run({name: '4', rough: true, rec: 1})]));
        expect(h).toContain('A 21 jelölt pályából 3 pályáról van felvétel');
        expect(h).toContain('5 felvétel · legutóbb 2026/27 telén');
        expect(h).toContain('1 pálya nem meredekebb a kitáblázottnál');
        expect(h).toContain('1 pályáról még kevés a felvétel');
        expect(h).toContain('1 pályának van meredekebb szakasza');
    });
    it('puts the marked colour and the measured steepness side by side', () => {
        const h = show('en', [run({name: '2', signed: 1, steeper: 1})]);
        expect(text(h)).toMatch(/Marked: Red .*Run 2 .*23% .*38%/);
        expect(text(h)).toContain('1 of its sections is steeper than marked');
    });
    it('is careful about a run known from one recording, or from few runs', () => {
        const one = text(show('hu', [run({rec: 1})]));
        expect(one).toContain('≈23%');
        expect(one).toContain('Egyetlen felvétel alapján');
        const few = text(show('hu', [run({rough: true})]));
        expect(few).toContain('≈38%');
        expect(few).toContain('Kevés felvett lesiklás alapján');
        expect(text(show('hu', [run()]))).not.toContain('≈');
    });
    it('offers the colours to choose from only when there are more of them', () => {
        expect(show('hu', [run(), run({name: '3'})])).not.toContain('role="radio"');
        const h = show('hu', [run(), run({name: '3', signed: 2})]);
        expect(h.match(/role="radio"/g)).toHaveLength(3);
        expect(text(h)).toMatch(/Mind .*Kék .*Fekete/);
    });
    it('has rows that are big enough to tap', () => {
        const rows = show('hu', [run()]).match(/<button[^>]*data-testid="resort-run"[^>]*>/g)!;
        expect(rows).toHaveLength(1);
        expect(rows[0]).toContain('min-h-[44px]');
    });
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

describe('the runs that are still missing', () => {
    const gone = (n: number): MissingRun[] => Array.from({length: n}, (_, i) => ({name: `${i + 1}a`, signed: 1, c: [14.9, 47.7]}));
    const body = (missing: MissingRun[] | undefined, lang = 'hu', picture = {url: null as string | null, busy: false, onMake: () => {}, onShare: () => {}}) => (vi.stubGlobal('navigator', {language: lang}),
        renderToStaticMarkup(<LangProvider><ResortBody resort={{...resort([run()]), missing}} onRun={() => {}} picture={picture}/></LangProvider>));
    it('are named, with their marked colour', () => {
        const h = text(body([{name: '9a · Leckerplan', signed: 1, c: [0, 0]}, {name: 'Zufahrt', signed: null, c: [0, 0]}]));
        expect(h).toContain('2 pálya még hiányzik');
        expect(h).toMatch(/Kitáblázva: Piros .*9a · Leckerplan .*Zufahrt/);
        expect(text(body(gone(1)))).toContain('1 pálya még hiányzik Erről még senki');
    });
    it('are shown a few at a time where there are many', () => {
        const h = text(body(gone(20), 'en'));
        expect(h).toContain('20 runs are still missing');
        expect(h).toContain('Run 8a');
        expect(h).not.toContain('Run 9a');
        expect(h).toContain('Show all 20');
        expect(text(body(gone(8), 'en'))).not.toContain('Show all');
    });
    it('can be made into a picture, which is seen before it is shared', () => {
        expect(text(body(gone(2)))).toContain('Kép készítése');
        expect(body(gone(2), 'hu', {url: null, busy: true, onMake: () => {}, onShare: () => {}})).toMatch(/<button[^>]*disabled[^>]*>Készül a kép…</);
        const h = body(gone(2), 'hu', {url: 'blob:x', busy: false, onMake: () => {}, onShare: () => {}});
        expect(h).toMatch(/<img[^>]*src="blob:x"/);
        expect(text(h)).toContain('Kép megosztása');
        expect(text(h)).not.toContain('Kép készítése');
    });
    it('a lift pass over many ski areas is not counted: most of its runs are on their pages', () => {
        const h = renderToStaticMarkup(<LangProvider><ResortBody resort={{...resort([run()]), pass: true}} onRun={() => {}}/></LangProvider>);
        expect(h).toContain('1 · Blaue');
        expect(text(h)).not.toContain('jelölt pályából');
    });
    it('are what the first line leaves out', () => {
        expect(text(body(gone(2)))).toContain('A 21 jelölt pályából 19 pályáról van felvétel');
    });
    it('are none where every run is known, and not spoken of where the map does not say', () => {
        expect(text(body([]))).toContain('Minden jelölt pályáról van felvétel');
        expect(text(body(undefined))).not.toMatch(/hiányzik|Minden jelölt/);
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
        expect(h).toContain('≈23%');
        expect(h).toContain(STRINGS.en['est.unnamed']);
        expect(h).not.toMatch(/0 recordings|steeper than marked|no steeper/);
    });
    it('has a line at the top with its name, or with its town', () => {
        const chip = (p: Resort) => text(renderToStaticMarkup(<LangProvider><ResortChip resort={p} onClick={() => {}} onClose={() => {}}/></LangProvider>));
        vi.stubGlobal('navigator', {language: 'en'});
        expect(chip(place())).toContain('Hochkar 2 runs, estimated steepness');
        expect(chip(place({name: '', near: 'Lipka'}))).toContain('Ski area near Lipka 2 runs, estimated steepness');
    });
});
