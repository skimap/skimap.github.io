import {describe, expect, it} from 'vitest'
import type maplibregl from 'maplibre-gl'
import {flagImage, meetFeatures, meetOnTop, onMeetTap, setMeetMarker} from './meetLayer'

function fakeMap() {
    const calls: [string, ...unknown[]][] = []
    const sources: Record<string, {setData: (d: unknown) => void}> = {}
    const layers: string[] = []
    const listeners: Record<string, ((e: unknown) => void)[]> = {}
    let rendered: unknown[] = []
    const map = {
        getSource: (id: string) => sources[id],
        addSource: (id: string) => { calls.push(['addSource', id]); sources[id] = {setData: d => { calls.push(['setData', d]) }} },
        addImage: (id: string) => { calls.push(['addImage', id]) },
        hasImage: (id: string) => calls.some(c => c[0] === 'addImage' && c[1] === id),
        addLayer: (l: {id: string}) => { calls.push(['addLayer', l.id]); layers.push(l.id) },
        moveLayer: (id: string, before?: string) => {
            calls.push(['moveLayer', id, before])
            if (before === undefined && layers.includes(id)) { layers.splice(layers.indexOf(id), 1); layers.push(id) }
        },
        getStyle: () => ({layers: layers.map(id => ({id}))}),
        getLayer: (id: string) => layers.includes(id) ? {id} : undefined,
        queryRenderedFeatures: () => rendered,
        on: (ev: string, fn: (e: unknown) => void) => { (listeners[ev] ??= []).push(fn) },
        off: (ev: string, fn: (e: unknown) => void) => { listeners[ev] = (listeners[ev] ?? []).filter(f => f !== fn) },
    }
    return {
        map: map as unknown as maplibregl.Map, calls, layers, listeners,
        setRendered: (r: unknown[]) => { rendered = r },
        click: () => (listeners.click ?? []).slice().forEach(f => f({point: {x: 1, y: 2}})),
    }
}

describe('meetFeatures', () => {
    it('is empty without a meeting point', () => {
        expect(meetFeatures(null, 'Meeting point').features).toEqual([]);
    });
    it('puts the point at lon, lat with its label', () => {
        const f = meetFeatures({lat: 47.5, lon: 12.25, label: 'Top'}, 'Meeting point').features[0];
        expect(f.geometry).toEqual({type: 'Point', coordinates: [12.25, 47.5]});
        expect(f.properties?.label).toBe('Top');
    });
    it('writes the untitled label for an empty one', () => {
        expect(meetFeatures({lat: 1, lon: 2, label: ''}, 'Meeting point').features[0].properties?.label).toBe('Meeting point');
    });
    it('keeps a hostile label as plain text', () => {
        expect(meetFeatures({lat: 1, lon: 2, label: '<b>x</b>'}, 'u').features[0].properties?.label).toBe('<b>x</b>');
    });
});

describe('flagImage', () => {
    const img = flagImage();
    const alpha = (x: number, y: number) => img.data[(y * 32 + x) * 4 + 3];
    it('is 32x32 RGBA', () => {
        expect([img.width, img.height, img.data.length]).toEqual([32, 32, 32 * 32 * 4]);
    });
    it('has a pole down the left edge', () => {
        expect(alpha(1, 31)).toBe(255);
        expect(alpha(1, 0)).toBe(255);
    });
    it('has cloth right of the pole in the top half only', () => {
        expect(alpha(10, 4)).toBe(255);
        expect(alpha(10, 28)).toBe(0);
        expect(alpha(31, 31)).toBe(0);
    });
});

describe('setMeetMarker', () => {
    const meet = {lat: 47, lon: 12, label: 'Top'};
    it('does nothing for null on a map without the source', () => {
        const f = fakeMap();
        setMeetMarker(f.map, null, 'u');
        expect(f.calls).toEqual([]);
    });
    it('adds image, source and layers once, feeds the data and keeps the flag on top', () => {
        const f = fakeMap();
        setMeetMarker(f.map, meet, 'u');
        expect(f.calls.filter(c => c[0] === 'addImage')).toEqual([['addImage', 'meet-flag']]);
        expect(f.calls.filter(c => c[0] === 'addLayer').map(c => c[1])).toEqual(['meet-flag', 'meet-label']);
        const data = f.calls.find(c => c[0] === 'setData')![1] as {features: {properties: {label: string}}[]};
        expect(data.features[0].properties.label).toBe('Top');
        expect(f.calls.filter(c => c[0] === 'moveLayer')).toEqual([['moveLayer', 'meet-flag', undefined], ['moveLayer', 'meet-label', undefined]]);
        f.calls.length = 0;
        setMeetMarker(f.map, meet, 'u');
        expect(f.calls.filter(c => c[0] === 'addImage' || c[0] === 'addLayer' || c[0] === 'addSource')).toEqual([]);
        expect(f.calls.filter(c => c[0] === 'moveLayer').map(c => c[1])).toEqual(['meet-flag', 'meet-label']);
    });
    it('clears the data with null once drawn', () => {
        const f = fakeMap();
        setMeetMarker(f.map, meet, 'u');
        f.calls.length = 0;
        setMeetMarker(f.map, null, 'u');
        expect((f.calls.find(c => c[0] === 'setData')![1] as {features: unknown[]}).features).toEqual([]);
    });
});

describe('onMeetTap', () => {
    it('does not fire without the flag layer', () => {
        const f = fakeMap();
        let n = 0;
        onMeetTap(f.map, () => n++);
        f.setRendered([{}]);
        f.click();
        expect(n).toBe(0);
    });
    it('fires when the flag is under the tap, not otherwise, and stops after being removed', () => {
        const f = fakeMap();
        f.layers.push('meet-flag');
        let n = 0;
        const off = onMeetTap(f.map, () => n++);
        f.setRendered([{}]);
        f.click();
        expect(n).toBe(1);
        f.setRendered([]);
        f.click();
        expect(n).toBe(1);
        f.setRendered([{}]);
        off();
        f.click();
        expect(n).toBe(1);
    });
});

describe('meetOnTop', () => {
    it('treats a map without the flag as nothing to do', () => {
        const f = fakeMap();
        f.layers.push('live-circle');
        expect(meetOnTop(f.map)).toBe(true);
    });
    it('is true after setMeetMarker and false once a layer is added above', () => {
        const f = fakeMap();
        setMeetMarker(f.map, {lat: 1, lon: 2, label: 'x'}, 'u');
        expect(meetOnTop(f.map)).toBe(true);
        f.layers.push('live-circle');
        expect(meetOnTop(f.map)).toBe(false);
    });
    it('is true again after one more setMeetMarker, so a styledata redraw does not loop', () => {
        const f = fakeMap();
        setMeetMarker(f.map, {lat: 1, lon: 2, label: 'x'}, 'u');
        f.layers.push('live-circle', 'live-label');
        setMeetMarker(f.map, {lat: 1, lon: 2, label: 'x'}, 'u');
        expect(meetOnTop(f.map)).toBe(true);
        expect(f.layers.slice(-2)).toEqual(['meet-flag', 'meet-label']);
    });
});
