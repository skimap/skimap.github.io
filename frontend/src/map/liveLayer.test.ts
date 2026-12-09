import {describe, expect, it} from 'vitest'
import {liveFeatures, memberColor} from './liveLayer'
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
    it('adds ? to the label only when lost', () => {
        const label = (age: number) => liveFeatures([m('Ann', {age})], 'me').features[0].properties?.label;
        expect(label(10)).toBe('Ann');
        expect(label(200)).toBe('Ann');
        expect(label(400)).toBe('Ann?');
    });
    it('keeps a hostile name as plain text', () => {
        const name = '<img src=x onerror=alert(1)>';
        expect(liveFeatures([m('a', {name})], 'me').features[0].properties?.name).toBe(name);
    });
});
