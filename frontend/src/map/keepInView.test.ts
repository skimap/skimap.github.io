import {describe, expect, it} from 'vitest'
import type {LatLon} from '../route/graph'
import {createKeeper, KEEP_MARGIN, panFor, type KeepMap, type SheetBox} from './keepInView'

const phone = {w: 390, h: 844}, card = {left: 0, top: 338, width: 390};
const wide = {w: 1280, h: 800}, side = {left: 892, top: 300, width: 380};

describe('panFor', () => {
    it.each([
        [{x: 200, y: 398}, phone, card, 120, [0, 132]],     // the slope the review tapped
        [{x: 200, y: 200}, phone, card, 120, null],
        [{x: 200, y: 130}, phone, card, 120, [0, -62]],
        [{x: 200, y: 250}, {w: 568, h: 320}, {left: 0, top: 128, width: 568}, 120, [0, 126]],   // no free band: the middle, 124
        [{x: 1000, y: 500}, wide, side, 72, [180, 0]],
        [{x: 1000, y: 200}, wide, side, 72, null],          // above the card
        [{x: 500, y: 500}, wide, side, 72, null],
    ])('%o', (p, view, sheet, top, want) => expect(panFor(p, view, sheet, top)).toEqual(want));

    it.each([
        [{x: 200, y: 700}, phone, card, 120],
        [{x: 200, y: 20}, phone, card, 120],
        [{x: 200, y: 250}, {w: 568, h: 320}, {left: 0, top: 128, width: 568}, 120],
        [{x: 200, y: 60}, {w: 568, h: 320}, {left: 0, top: 100, width: 568}, 120], // the card reaches over the top bar
        [{x: 1200, y: 700}, wide, side, 72],
    ])('one slide is enough: %o', (p, view, sheet, top) => {
        const [dx, dy] = panFor(p, view, sheet, top)!;
        expect(panFor({x: p.x - dx, y: p.y - dy}, view, sheet, top)).toBeNull();
    });
    it('leaves a gap a slope fits in', () => expect(KEEP_MARGIN).toBe(72));
});

/** A map seen from straight above: 1 degree is 1000 px, and a pan moves the picture at once. */
function fakeMap(size = phone) {
    const on: Record<string, ((e: object) => void)[]> = {};
    let shift = [0, 0], moving = false;
    const pans: [number, number][] = [];
    const map: KeepMap = {
        on: (ev, fn) => { (on[ev] ??= []).push(fn); },
        off: (ev, fn) => { on[ev] = (on[ev] ?? []).filter(f => f !== fn); },
        project: ([lon, lat]) => ({x: lon * 1000 - shift[0], y: lat * 1000 - shift[1]}),
        getContainer: () => ({clientWidth: size.w, clientHeight: size.h}),
        isMoving: () => moving,
        panBy: (offset, options, tag) => {
            expect(options).toEqual({duration: 250});
            moving = true;
            fire('movestart', tag);
            moving = false;
            shift = [shift[0] + offset[0], shift[1] + offset[1]];
            pans.push(offset);
        },
    };
    const fire = (ev: string, e: object = {}) => (on[ev] ?? []).forEach(f => f(e));
    return {map, pans, fire, listeners: () => Object.values(on).flat().length, fly: () => { moving = true; fire('movestart'); moving = false; }};
}
const at = (x: number, y: number): LatLon => [y / 1000, x / 1000];
const box = (top: number): SheetBox => ({left: 0, top, width: 390});
const ready = {topInset: 120, off: false};

describe('createKeeper', () => {
    it('slides for a tap once its card is there, and again when the card grows', () => {
        const m = fakeMap(), k = createKeeper(m.map), p = at(200, 398);
        k.update(p, null, ready);
        expect(m.pans).toEqual([]);
        k.update(p, box(600), ready); // loading: a low card
        expect(m.pans).toEqual([]);
        k.update(p, box(338), ready);
        expect(m.pans).toEqual([[0, 132]]);
        k.update(p, box(338), ready);
        expect(m.pans).toHaveLength(1);
    });
    it.each(['dragstart', 'zoomstart', 'rotatestart'])('stops at the person\'s first %s, also while the card is loading', ev => {
        const m = fakeMap(), k = createKeeper(m.map), p = at(200, 398);
        k.update(p, box(600), ready);
        m.fire(ev, {originalEvent: {}});
        k.update(p, box(338), ready);
        expect(m.pans).toEqual([]);
        k.update(at(200, 398), box(338), ready); // a new tap
        expect(m.pans).toHaveLength(1);
    });
    it('its own slide, and a map that only changed its size, do not stop it', () => {
        const m = fakeMap(), k = createKeeper(m.map), p = at(200, 398);
        k.update(p, box(338), ready);
        m.fire('movestart'); // resize: not moving
        m.fire('zoomstart');
        k.update(p, box(300), ready);
        expect(m.pans).toEqual([[0, 132], [0, 38]]);
    });
    it('does not pull the map back from where the app flew to (a search, the own position)', () => {
        const m = fakeMap(), k = createKeeper(m.map), p = at(200, 398);
        k.update(p, box(600), ready);
        m.fly();
        k.update(p, box(338), ready);
        expect(m.pans).toEqual([]);
    });
    it('slides once per tap: a card that was covered and comes back leaves the map alone', () => {
        const m = fakeMap(), k = createKeeper(m.map), a = at(200, 398), b = at(200, 700);
        k.update(a, box(600), ready);
        k.update(null, null, ready);
        k.update(a, box(338), ready);
        expect(m.pans).toEqual([]);
        k.update(b, box(338), ready);
        expect(m.pans).toHaveLength(1);
        k.update(a, box(338), ready); // Back to the card underneath
        expect(m.pans).toHaveLength(1);
    });
    it('never slides while a route is followed, nor for that tap afterwards', () => {
        const m = fakeMap(), k = createKeeper(m.map), p = at(200, 398);
        k.update(p, box(338), {...ready, off: true});
        k.update(p, box(338), ready);
        expect(m.pans).toEqual([]);
    });
    it('takes its listeners off the map', () => {
        const m = fakeMap(), k = createKeeper(m.map);
        expect(m.listeners()).toBeGreaterThan(0);
        k.stop();
        expect(m.listeners()).toBe(0);
    });
});
