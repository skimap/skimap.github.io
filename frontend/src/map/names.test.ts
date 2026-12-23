import {describe, expect, it} from 'vitest'
import {drawsNames, NAMES_ON, nameLayers, namesDimmed, namesPaint, namesVisibility, storedNames} from './names'
import {STRINGS} from '../i18n'

const shown = (l: ReturnType<typeof nameLayers>) =>
    Object.fromEntries(l.map(x => [x.id, (x.layout as {visibility: string}).visibility]));

describe('storedNames', () => {
    it('is both on for nothing stored and for anything unreadable', () => {
        for (const raw of [null, '{', 'null', '7', '{"runs":0}', '{"runs":false}', '{"runs":"no","lifts":true}']) {
            expect(storedNames(raw), String(raw)).toEqual(NAMES_ON);
        }
        expect(NAMES_ON).toEqual({runs: true, lifts: true});
    });
    it('reads a stored choice', () => {
        expect(storedNames('{"runs":false,"lifts":true}')).toEqual({runs: false, lifts: true});
    });
});

describe('nameLayers', () => {
    const layers = nameLayers(NAMES_ON, true, false);
    const by = Object.fromEntries(layers.map(l => [l.id, l])) as Record<string, any>;

    it('draws lift lines, slope names and lift names from the names layer', () => {
        expect(layers.map(l => l.id)).toEqual(['lift-lines', 'run-names', 'lift-names']);
        for (const l of layers) expect(l).toMatchObject({source: 'europe', 'source-layer': 'names'});
        expect([by['lift-lines'].minzoom, by['run-names'].minzoom, by['lift-names'].minzoom]).toEqual([13, 14, 13]);
        expect(by['lift-lines'].filter).toEqual(['==', ['get', 'kind'], 'lift']);
        expect(by['run-names'].filter).toEqual(['==', ['get', 'kind'], 'run']);
        expect(by['lift-names'].filter).toEqual(['==', ['get', 'kind'], 'lift']);
    });
    it('writes the names along their lines, upright, leaving out those that would overlap', () => {
        for (const id of ['run-names', 'lift-names']) {
            expect(by[id].layout).toMatchObject({'symbol-placement': 'line', 'text-field': ['get', 'name'],
                'text-font': ['Noto Sans Medium'], 'text-max-angle': 35, 'text-keep-upright': true});
            expect(by[id].layout).not.toHaveProperty('text-allow-overlap');
            expect(by[id].paint['text-halo-width']).toBe(1.5);
        }
    });
    it('follows each switch: the lift lines go with the lift names', () => {
        expect(shown(nameLayers({runs: false, lifts: false}, true, false)))
            .toEqual({'lift-lines': 'none', 'run-names': 'none', 'lift-names': 'none'});
        expect(shown(nameLayers({runs: true, lifts: false}, true, false)))
            .toEqual({'lift-lines': 'none', 'run-names': 'visible', 'lift-names': 'none'});
        expect(shown(nameLayers({runs: false, lifts: true}, true, false)))
            .toEqual({'lift-lines': 'visible', 'run-names': 'none', 'lift-names': 'visible'});
    });
    it('draws nothing in the heat view', () => {
        expect(Object.values(shown(nameLayers(NAMES_ON, false, false)))).toEqual(['none', 'none', 'none']);
    });
    it('steps back when dimmed', () => {
        expect(namesPaint(false)).toEqual({'lift-lines': ['line-opacity', 1], 'run-names': ['text-opacity', 1],
            'lift-names': ['text-opacity', 1]});
        expect(namesPaint(true)).toEqual({'lift-lines': ['line-opacity', 0.35], 'run-names': ['text-opacity', 0.35],
            'lift-names': ['text-opacity', 0.35]});
        for (const l of nameLayers(NAMES_ON, true, true)) expect(Object.values(l.paint as object)).toContain(0.35);
    });
});

describe('the shared rules', () => {
    it('draws names in the piste and sun views only', () => {
        expect((['piste', 'sun', 'heat'] as const).map(drawsNames)).toEqual([true, true, false]);
    });
    it('shows each layer by its switch, the lift lines with the lift names, and none where names are not drawn', () => {
        expect(namesVisibility({runs: true, lifts: false}, true))
            .toEqual({'lift-lines': 'none', 'run-names': 'visible', 'lift-names': 'none'});
        expect(namesVisibility({runs: false, lifts: true}, true))
            .toEqual({'lift-lines': 'visible', 'run-names': 'none', 'lift-names': 'visible'});
        expect(namesVisibility(NAMES_ON, false)).toEqual({'lift-lines': 'none', 'run-names': 'none', 'lift-names': 'none'});
    });
    it('fades for a day, a shown track or a selected section, not in a plain view', () => {
        expect(namesDimmed(false, [], null)).toBe(false);
        expect(namesDimmed(undefined, [], null)).toBe(false);
        expect(namesDimmed(true, [], null)).toBe(true);
        expect(namesDimmed(false, [1], null)).toBe(true);
        expect(namesDimmed(false, [], 'a')).toBe(true);
    });
});

describe('names strings', () => {
    it('are in both languages', () => {
        expect([STRINGS.hu['names.runs'], STRINGS.hu['names.lifts']]).toEqual(['Pályanevek', 'Liftek nevei']);
        expect([STRINGS.en['names.runs'], STRINGS.en['names.lifts']]).toEqual(['Slope names', 'Lift names']);
    });
});
