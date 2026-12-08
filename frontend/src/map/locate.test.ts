import {describe, expect, it} from 'vitest'
import {geoErrorKey, headingFrom, modeFor, shouldRearm, triggersFor} from './locate'

describe('headingFrom', () => {
    it('prefers the iPhone compass heading', () => {
        expect(headingFrom({webkitCompassHeading: 90, alpha: 10})).toBe(90);
    });
    it('turns an absolute alpha into a clockwise heading', () => {
        expect(headingFrom({alpha: 30, absolute: true})).toBe(330);
        expect(headingFrom({alpha: 0, absolute: true})).toBe(0);
    });
    it('ignores a relative alpha', () => {
        expect(headingFrom({alpha: 30, absolute: false})).toBeNull();
        expect(headingFrom({alpha: 30})).toBeNull();
    });
    it('gives null without data', () => {
        expect(headingFrom({alpha: null, absolute: true})).toBeNull();
        expect(headingFrom({webkitCompassHeading: NaN, alpha: null})).toBeNull();
    });
});

describe('geoErrorKey', () => {
    it.each([[1, 'locate.denied'], [2, 'locate.unavailable'], [3, 'locate.timeout'], [99, 'locate.unavailable']])(
        'maps %s to %s', (code, key) => {
            expect(geoErrorKey(code)).toBe(key);
        });
});

describe('modeFor', () => {
    it.each([
        ['OFF', 'off'], ['WAITING_ACTIVE', 'follow'], ['ACTIVE_LOCK', 'follow'], ['BACKGROUND', 'shown'],
        ['ACTIVE_ERROR', 'error'], ['BACKGROUND_ERROR', 'error'], [undefined, 'off'],
    ] as const)('shows %s as %s', (state, mode) => {
        expect(modeFor(state)).toBe(mode);
    });
});

describe('triggersFor', () => {
    it('retries from an error in one tap', () => {
        // GeolocateControl.trigger() goes from an error state to OFF; a second call starts again.
        expect(triggersFor('ACTIVE_ERROR')).toBe(2);
        expect(triggersFor('BACKGROUND_ERROR')).toBe(2);
    });
    it.each(['OFF', 'WAITING_ACTIVE', 'ACTIVE_LOCK', 'BACKGROUND'] as const)('needs one call from %s', state => {
        expect(triggersFor(state)).toBe(1);
    });
});

describe('triggersFor while following (want)', () => {
    it('never turns the watch off: a tap on a running watch does nothing', () => {
        expect(triggersFor('ACTIVE_LOCK', true)).toBe(0);
        expect(triggersFor('WAITING_ACTIVE', true)).toBe(0);
    });
    it('starts the watch from off, and puts the camera back on the dot from background (one call each)', () => {
        expect(triggersFor('OFF', true)).toBe(1);
        expect(triggersFor('BACKGROUND', true)).toBe(1);
    });
    it('starts over from an error with two calls', () => {
        expect(triggersFor('ACTIVE_ERROR', true)).toBe(2);
        expect(triggersFor('BACKGROUND_ERROR', true)).toBe(2);
    });
    it('keeps the plain tap behaviour when not following', () => {
        expect(triggersFor('ACTIVE_LOCK', false)).toBe(1);
        expect(triggersFor('BACKGROUND')).toBe(1);
    });
});

describe('shouldRearm', () => {
    it('re-arms an ended watch while following, unless the position was refused', () => {
        expect(shouldRearm('OFF', true, false)).toBe(true);
        expect(shouldRearm('OFF', true, true)).toBe(false);
        expect(shouldRearm('OFF', false, false)).toBe(false);
        expect(shouldRearm('ACTIVE_LOCK', true, false)).toBe(false);
        expect(shouldRearm(undefined, true, false)).toBe(false);
    });
});
