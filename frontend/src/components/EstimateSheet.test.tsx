import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {EstimateBody, estimateTitle} from './EstimateSheet'
import {readProjectFile} from '../testSupport'
import {LangProvider, STRINGS} from '../i18n'
import type {Estimate} from '../map/estimate'

const E: Estimate = {id: 'r1', name: 'Hahnenkamm', diff: 'advanced', avg: 23.4, max: 41.2, len: 1234, drop: 310};
const en = (e: Estimate) => (vi.stubGlobal('navigator', {language: 'en'}),
    renderToStaticMarkup(<LangProvider><EstimateBody e={e}/></LangProvider>));

afterEach(() => vi.unstubAllGlobals());

describe('EstimateBody', () => {
    it('marks the terrain-model numbers with ≈ and gives length and drop', () => {
        const h = en(E);
        expect(h).toContain('≈23%');
        expect(h).toContain('≈41%');
        expect(h).toContain('1.2 km');
        expect(h).toContain('≈310 m');
    });
    it('says where the numbers come from', () => {
        expect(en(E)).toContain('Rough estimate from the terrain. No recorded runs here yet.');
        expect(STRINGS.hu['est.note']).toBe('Becslés a domborzatból. Itt még nincs felvett lesiklás.');
    });
    it('says where the measured numbers are when the run has recordings that are switched off', () => {
        const h = en({...E, recorded: true});
        expect(h).toContain(STRINGS.en['est.noteRecorded']);
        expect(h).not.toContain('No recorded runs here yet');
        // it names the switch as the switch is labelled
        for (const lang of ['hu', 'en'] as const) expect(STRINGS[lang]['est.noteRecorded']).toContain(STRINGS[lang]['layers.recorded']);
    });
    it('names the official difficulty with the legend names', () => {
        expect(en(E)).toContain(STRINGS.en['group.black']);
        expect(en({...E, diff: 'easy'})).toContain(STRINGS.en['group.blue']);
        expect(en({...E, diff: null})).not.toContain(STRINGS.en['est.marked'].split('{')[0]);
    });
    it('has no Report button: no tracks, nothing to report', () => {
        expect(en(E)).not.toContain(STRINGS.en['report.button']);
        expect(en(E)).not.toContain('<button');
    });
});

describe('estimateTitle', () => {
    it('names an unnamed run', () => {
        expect(estimateTitle({...E, name: null}, k => STRINGS.en[k])).toBe('Unnamed run');
        expect(STRINGS.hu['est.unnamed']).toBe('Névtelen pálya');
        expect(estimateTitle(E, k => STRINGS.en[k])).toBe('Hahnenkamm');
        expect(estimateTitle({...E, name: '2'}, k => STRINGS.en[k])).toBe('Run 2');
    });
});

describe('tap order', () => {
    it('asks for an estimated run only after segments and descents', () => {
        const src = readProjectFile('src/components/MapView.tsx');
        const seg = src.indexOf("layers: ['segments-hit']");
        const desc = src.indexOf("layers: ['descents-hit']");
        const eu = src.indexOf("layers: ['eu-runs-hit', 'eu-covered-hit']");
        expect(seg).toBeGreaterThan(0);
        expect(desc).toBeGreaterThan(seg);
        expect(eu).toBeGreaterThan(desc);
    });
    it('opens the estimate sheet from SkiMap', () => {
        const src = readProjectFile('src/components/SkiMap.tsx');
        expect(src).toContain('onEstimate={selectEstimate}');
        expect(src).toContain("<EstimateSheet");
        // and marks the run on the map
        expect(src).toContain('estimate={estimate?.id ?? null}');
    });
});
