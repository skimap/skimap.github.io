import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider, STRINGS} from '../i18n'
import type {Resort, ResortRun} from '../resort/resorts'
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

describe('ResortChip', () => {
    it('names the area and how many runs were measured', () => {
        vi.stubGlobal('navigator', {language: 'hu'});
        const h = renderToStaticMarkup(<LangProvider><ResortChip resort={resort([run(), run()])} onClick={() => {}}/></LangProvider>);
        expect(text(h)).toContain('Hochkar · 2 mért pálya');
        expect(h).toContain('min-h-[44px]');
    });
});
