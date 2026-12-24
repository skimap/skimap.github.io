import {describe, expect, it} from 'vitest'
import type {MyUpload} from './client'
import {boundsOf, byFirst, cropFor, isNear, myAreas, placeLabels, shortName} from './myAreas'

const day = (over: Partial<MyUpload>): MyUpload =>
    ({id: 'u', added: '2026-12-20', season: '2026/27', parts: 5, resort: 'Hochkar', date: '2026-12-19', km: 20.4, status: 'map', sketch: [[14.9, 47.7], [14.92, 47.72]], ...over});

describe('myAreas', () => {
    const days = [
        day({id: '1'}), day({id: '2', date: '2025-01-03', status: 'hidden', sketch: [[14.94, 47.74]]}),
        day({id: '3', resort: 'Val Gardena, Gröden, Gherdëina', date: null, added: '2024-02-01', km: 40, status: 'tonight', sketch: [[11.7, 46.5]]}),
        day({id: '4', resort: null, km: 3}),
    ];
    const m = myAreas(days, []);
    it('puts the days of a ski area together, the most days first', () => {
        expect(m.areas.map(a => [a.name, a.days, Math.round(a.km)])).toEqual([['Hochkar', 2, 41], ['Val Gardena, Gröden, Gherdëina', 1, 40]]);
    });
    it('counts every day: hidden ones, tonight\'s, and those of no known area', () => {
        expect(m).toMatchObject({days: 4, unnamed: 1});
        expect(m.km).toBeCloseTo(83.8);
    });
    it('stands in the middle of the days skied there', () => {
        expect(m.areas[0].at![0]).toBeCloseTo(47.725);
        expect(m.areas[0].at![1]).toBeCloseTo(14.925);
    });
    it('stands at the area itself when the days have no picture, and nowhere when that is unknown', () => {
        const bare = [day({sketch: []}), day({resort: 'X', sketch: []})];
        expect(myAreas(bare, [['Hochkar', 47.71, 14.91]]).areas.map(a => a.at)).toEqual([[47.71, 14.91], null]);
    });
    it('lights up the oldest first; a day without its date counts by when it was added', () => {
        expect(byFirst(m.areas).map(a => shortName(a.name))).toEqual(['Val Gardena', 'Hochkar']);
    });
    it('is empty without days', () => {
        expect(myAreas([], [])).toEqual({areas: [], days: 0, km: 0, unnamed: 0});
    });
});

describe('shortName', () => {
    it('leaves out what a small map has no room for', () => {
        expect(['Skigebiet Fanningberg', 'Skiarea San Domenico', 'Ski Area Alpe Lusia', 'Kaprun - Kitzsteinhorn/Maiskogel', 'Val Gardena, Gröden, Gherdëina'].map(shortName))
            .toEqual(['Fanningberg', 'San Domenico', 'Alpe Lusia', 'Kaprun', 'Val Gardena']);
    });
    it('keeps a name that is short already, and one that is nothing else', () => {
        expect(['Damüls-Mellau', 'Annaberg - Reith', 'Skigebiet'].map(shortName)).toEqual(['Damüls-Mellau', 'Annaberg - Reith', 'Skigebiet']);
    });
});

describe('isNear', () => {
    it('is the normal map once a ski area fills the screen, and the overview further out', () => {
        expect([7, 9.5, 11, 12, 14].map(isNear)).toEqual([false, false, false, true, true]);
    });
});

describe('boundsOf', () => {
    it('holds every dot', () => {
        expect(boundsOf([{at: [47, 14]}, {at: null}, {at: [46, 11]}])).toEqual([11, 46, 14, 47]);
        expect(boundsOf([{at: null}])).toBeNull();
    });
});

describe('placeLabels', () => {
    const dot = (x: number, y: number, w = 80) => ({x, y, r: 14, w, h: 18});
    it('puts a name under its dot, else above, else beside it', () => {
        expect(placeLabels([dot(200, 100)], 400)).toEqual(['under']);
        expect(placeLabels([dot(200, 100), dot(200, 130)], 400)).toEqual(['over', 'under']);
        expect(placeLabels([dot(200, 100), dot(200, 130), dot(200, 70)], 400)).toEqual(['right', 'under', 'over']);
        expect(placeLabels([dot(350, 100, 60), dot(350, 130), dot(350, 70)], 400)[0]).toBe('left');
    });
    it('leaves out a name that has no room; the areas with more days go first', () => {
        const crowd = [dot(200, 100), dot(200, 126), dot(200, 74), dot(230, 100), dot(170, 100)];
        expect(placeLabels(crowd, 400)[0]).toBeNull();
        // the same place twice: the first gets its name, the second has to look elsewhere
        expect(placeLabels([dot(200, 100), dot(204, 100)], 400)).toEqual(['under', 'over']);
    });
    it('never runs over an edge', () => {
        expect(placeLabels([dot(20, 100)], 400)).toEqual(['right']);
        expect(placeLabels([dot(20, 100, 390)], 400)).toEqual([null]);
        expect(placeLabels([dot(200, 100)], 400, 110)).toEqual(['over']);
    });
});

describe('cropFor', () => {
    it('is the biggest piece of the map in the shape of the picture, with the dots in the middle', () => {
        expect(cropFor([[100, 200], [200, 300]], {w: 375, h: 812}, 375 / 250)).toEqual({x: 0, y: 125, w: 375, h: 250});
        expect(cropFor([[600, 400]], {w: 1280, h: 800}, 1)).toEqual({x: 200, y: 0, w: 800, h: 800});
    });
    it('stays on the map', () => {
        expect(cropFor([[100, 10]], {w: 375, h: 812}, 1.5).y).toBe(0);
        expect(cropFor([[100, 800]], {w: 375, h: 812}, 1.5).y).toBe(562);
    });
});
