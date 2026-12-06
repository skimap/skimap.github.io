import {describe, expect, it} from 'vitest'
import {geoErrorKey, headingFrom} from './locate'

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
