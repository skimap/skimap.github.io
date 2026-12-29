import {describe, expect, it, vi} from 'vitest'
import {glide, liveFeatures, memberColor, moved, onTheWay, setMembers} from './liveLayer'
import type {Member} from '../live/client'

const m = (id: string, over: Partial<Member> = {}): Member =>
    ({id, name: id, lat: 47, lon: 12, acc: 10, age: 5, eta: null, ...over})

describe('liveFeatures', () => {
    it('leaves out my own member', () => {
        const f = liveFeatures([m('me'), m('a')], 'me');
        expect(f.features.map(x => x.properties?.name)).toEqual(['a']);
    });
    it('leaves out members without a position', () => {
        const f = liveFeatures([m('a', {lat: null, lon: null}), m('b', {lat: 47, lon: null}), m('c')], 'me');
        expect(f.features.map(x => x.properties?.name)).toEqual(['c']);
    });
    it('puts the point at lon, lat', () => {
        const f = liveFeatures([m('a', {lat: 47.5, lon: 12.25})], 'me');
        expect(f.features[0].geometry).toEqual({type: 'Point', coordinates: [12.25, 47.5]});
    });
    it('buckets staleness at 120 and 300 seconds', () => {
        const stale = (age: number) => liveFeatures([m('a', {age})], 'me').features[0].properties?.stale;
        expect([0, 120, 121, 300, 301].map(stale)).toEqual(['fresh', 'fresh', 'old', 'old', 'lost']);
    });
    it('adds the time since the list arrived to every age', () => {
        expect(liveFeatures([m('a', {age: 100})], 'me', 30).features[0].properties?.stale).toBe('old');
    });
    it('keeps the colour stable for an id and varies it between ids', () => {
        expect(memberColor('abc')).toBe(memberColor('abc'));
        expect(memberColor('abc')).not.toBe(memberColor('abd'));
        expect(memberColor('abc')).toMatch(/^hsl\(\d{1,3}, 70%, 45%\)$/);
        expect(liveFeatures([m('abc')], 'me').features[0].properties?.color).toBe(memberColor('abc'));
    });
    it('writes how old a position is under the name once it is over two minutes old', () => {
        const label = (age: number) => liveFeatures([m('Ann', {age})], 'me', 0, a => `${Math.floor(a / 60)} min`).features[0].properties?.label;
        expect(label(10)).toBe('Ann');
        expect(label(120)).toBe('Ann');
        expect(label(200)).toBe('Ann\n3 min');
        expect(label(400)).toBe('Ann\n6 min');
    });
    it('never fades: an old position is a hollow dot, all others are full ones', () => {
        const added: {id: string; paint: Record<string, unknown>}[] = [];
        const map = {getSource: () => added.length ? {setData: () => {}} : undefined, addSource: () => {}, addLayer: (l: typeof added[0]) => { added.push(l) }} as never;
        setMembers(map, [m('a')], 'me');
        for (const l of added) expect(Object.keys(l.paint).filter(k => k.includes('opacity'))).toEqual([]);
        expect(JSON.stringify(added.find(l => l.id === 'live-circle')!.paint['circle-color'])).toContain('"lost"');
    });
    it('keeps a hostile name as plain text', () => {
        const name = '<img src=x onerror=alert(1)>';
        expect(liveFeatures([m('a', {name})], 'me').features[0].properties?.name).toBe(name);
    });
});

describe('friends glide to their new place', () => {
    const at = (fc: ReturnType<typeof liveFeatures>) => Object.fromEntries(fc.features.map(f => [f.properties!.id, f.geometry.coordinates]));
    const from = new Map<string, [number, number]>([['a', [12, 47]], ['far', [10, 47]]]);
    const to = liveFeatures([m('a', {lat: 47.01, lon: 12.02}), m('far', {lat: 47, lon: 12}), m('new', {lat: 47, lon: 12})], 'me');
    it('is between the two places on the way, and there at the end', () => {
        expect(at(glide(to, from, 0)).a).toEqual([12, 47]);
        expect(at(glide(to, from, 0.5)).a[0]).toBeCloseTo(12.01, 6);
        expect(at(glide(to, from, 1))).toEqual(at(to));
    });
    it('does not cross the country, and somebody new is just there', () => {
        const half = at(glide(to, from, 0.5));
        expect(half.far).toEqual([12, 47]);
        expect(half.new).toEqual([12, 47]);
    });
    it('needs no movement when nobody moved', () => {
        expect(moved(to, from)).toBe(true);
        expect(moved(liveFeatures([m('a')], 'me'), from)).toBe(false);
    });
    it('moves frame by frame, and at once for people who asked for less motion', () => {
        const run = (reduced: boolean) => {
            const frames = new Map<number, (t: number) => void>(), data: number[] = [];
            let id = 0;
            vi.stubGlobal('window', {matchMedia: () => ({matches: reduced})});
            vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => { frames.set(++id, f); return id });
            vi.stubGlobal('cancelAnimationFrame', (i: number) => frames.delete(i));
            const play = () => { for (let t = 0; frames.size && t < 4000; t += 100) { const now = [...frames.values()]; frames.clear(); now.forEach(f => f(t)) } };
            const src = {setData: (d: ReturnType<typeof liveFeatures>) => { data.push(d.features[0].geometry.coordinates[0]) }};
            const map = {getSource: () => src} as never;
            setMembers(map, [m('a')], 'me');
            play();
            data.length = 0;
            setMembers(map, [m('a', {lon: 12.01})], 'me');
            play();
            vi.unstubAllGlobals();
            return data;
        };
        const smooth = run(false);
        expect(smooth.length).toBeGreaterThan(5);
        expect(smooth).toEqual([...smooth].sort((a, b) => a - b));
        expect(smooth[smooth.length - 1]).toBe(12.01);
        expect(run(true)).toEqual([12.01]);
    });
    it('lets who joins grow out of a point, and who leaves go back into it', () => {
        const sizes = (ms: number) => Object.fromEntries(onTheWay(liveFeatures([m('stays'), m('joins')], 'me'), liveFeatures([m('stays'), m('leaves')], 'me').features, ms)
            .features.map(f => [f.properties!.id, f.properties!.size]));
        expect(sizes(0)).toEqual({stays: undefined, joins: 0, leaves: undefined});
        const half = sizes(120);
        expect(half.joins).toBeGreaterThan(.3);
        expect(half.leaves + half.joins).toBeCloseTo(1);
        expect(sizes(5000)).toEqual({stays: undefined, joins: undefined});
    });
});
