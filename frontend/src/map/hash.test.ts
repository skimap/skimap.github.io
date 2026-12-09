import {describe, expect, it} from 'vitest'
import {hashFor, parseHash} from './hash'

describe('parseHash', () => {
    it('parses a heat view', () => {
        expect(parseHash('#13/47.20500/12.69000/heat')).toEqual({zoom: 13, center: [47.205, 12.69], layer: 'heat'});
    });
    it('leaves the layer out of an old link', () => {
        expect(parseHash('#13/47.2/12.7')).toEqual({zoom: 13, center: [47.2, 12.7], layer: undefined});
    });
    it('parses a sun view', () => {
        expect(parseHash('#14/47.20500/12.69000/sun')?.layer).toBe('sun');
    });
    it('accepts an explicit piste layer', () => {
        expect(parseHash('#13/47.2/12.7/piste')?.layer).toBe('piste');
    });
    it.each(['#99/1/2', '#13/91/0', '#13/0/181', '', '#', '#abc', '#13/47.2', '#13/47.2/12.7/snow', '#13/47.2/12.7/heat/x'])(
        'rejects %j', h => {
            expect(parseHash(h)).toBeNull();
        });
});

describe('hashFor', () => {
    it('uses 5 decimals and a whole zoom from zoom 12', () => {
        expect(hashFor(13.6, 47.2049, 12.69, 'piste')).toBe('#14/47.20490/12.69000');
    });
    it('uses 3 decimals below zoom 12 and marks heat', () => {
        expect(hashFor(8, 47.2, 12.7, 'heat')).toBe('#8/47.200/12.700/heat');
    });
    it('marks the sun layer', () => {
        expect(hashFor(14, 47.2, 12.69, 'sun')).toBe('#14/47.20000/12.69000/sun');
    });
    it('round-trips', () => {
        expect(parseHash(hashFor(15.2, -33.91234, 18.42, 'heat'))).toEqual({zoom: 15, center: [-33.91234, 18.42], layer: 'heat'});
    });
});
