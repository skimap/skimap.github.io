import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import type {MyAreas} from '../day/myAreas'
import {LangProvider} from '../i18n'
import {MyAreasBody, MyAreasButton} from './MyAreasSheet'

const M: MyAreas = {days: 24, km: 611.7, unnamed: 1, areas: [
    {name: 'Hochkar', days: 9, km: 210.4, at: [47.7, 14.9], first: '2025-01-03'}, {name: 'Val Gardena', days: 1, km: 40, at: null, first: '2024-02-01'}]};
const show = (lang: 'hu' | 'en', x: React.ReactNode) => (vi.stubGlobal('navigator', {language: lang}), renderToStaticMarkup(<LangProvider>{x}</LangProvider>));
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
afterEach(() => vi.unstubAllGlobals());

describe('MyAreasBody', () => {
    it('has the totals, then every area with its days and km', () => {
        const h = text(show('hu', <MyAreasBody mine={M} onArea={() => {}}/>));
        expect(h).toContain('2 síterep · 24 síelős nap · 612 km');
        expect(h).toMatch(/Hochkar .*9 nap · 210 km/);
        expect(h).toContain('1 nap nem ismert síterepen');
        expect(text(show('en', <MyAreasBody mine={M} onArea={() => {}}/>))).toMatch(/Val Gardena .*1 day · 40 km/);
    });
    it('has no button for an area it cannot fly to', () => {
        expect(show('hu', <MyAreasBody mine={M} onArea={() => {}}/>).match(/<button/g)).toHaveLength(1);
    });
    it('shows no date', () => {
        expect(text(show('hu', <MyAreasBody mine={M} onArea={() => {}}/>))).not.toMatch(/20\d\d/);
    });
});

describe('MyAreasButton', () => {
    const up = (resort: string | null) => ({id: 'u', added: '2026-12-20', season: '', parts: 1, resort, km: 3, status: 'map' as const, sketch: []});
    it('is there once a day has a known area', () => {
        expect(show('hu', <MyAreasButton days={[up(null)]} onClick={() => {}}/>)).toBe('');
        const h = show('hu', <MyAreasButton days={[up('Hochkar'), up('Kaprun'), up('Kaprun')]} onClick={() => {}}/>);
        expect(text(h)).toMatch(/Síterepeim .*2/);
        expect(h).toContain('min-h-[44px]');
    });
});
