import {beforeEach, describe, expect, it} from 'vitest'
import {forgetAll, recall, remember} from './sheetMemory'

describe('sheetMemory', () => {
    beforeEach(forgetAll);
    it('recalls the default before anything is remembered', () => {
        expect(recall('about')).toEqual({detent: 'medium', scroll: 0});
    });
    it('keeps detent and scroll per key', () => {
        remember('about', {detent: 'large'});
        remember('about', {scroll: 400});
        expect(recall('about')).toEqual({detent: 'large', scroll: 400});
        expect(recall('day')).toEqual({detent: 'medium', scroll: 0});
    });
    it('ignores an undefined key', () => {
        remember(undefined, {detent: 'large', scroll: 9});
        expect(recall(undefined)).toEqual({detent: 'medium', scroll: 0});
    });
    it('forgetAll resets', () => {
        remember('about', {scroll: 5});
        forgetAll();
        expect(recall('about').scroll).toBe(0);
    });
});
