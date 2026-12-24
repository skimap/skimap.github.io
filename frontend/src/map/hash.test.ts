import {describe, expect, it} from 'vitest'
import {hashFor, isSameView, parseHash, resolveLayer, storedLayer} from './hash'

describe('parseHash', () => {
    it('parses a heat view', () => {
        expect(parseHash('#13/47.20500/12.69000/heat')).toEqual({zoom: 13, center: [47.205, 12.69], layer: 'heat'});
    });
    it('keeps a zoom with decimals', () => {
        expect(parseHash('#12.5/47.2/12.69')).toEqual({zoom: 12.5, center: [47.2, 12.69], layer: undefined});
    });
    it.each(['#12.5.3/47.2/12.69', '#25/47.2/12.69', '#19.5/47.2/12.69', '#/47.2/12.69'])('refuses the broken zoom of %s', hash => {
        expect(parseHash(hash)).toBeNull();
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

describe('resolveLayer', () => {
    const has = {heat: 'h.pmtiles', sun: 's.bin'};
    it('keeps a layer the site has', () => {
        expect(resolveLayer('sun', has)).toBe('sun');
        expect(resolveLayer('heat', has)).toBe('heat');
        expect(resolveLayer('piste', has)).toBe('piste');
    });
    it('falls back to piste for a layer the site lacks', () => {
        expect(resolveLayer('sun', {heat: 'h.pmtiles'})).toBe('piste');
        expect(resolveLayer('heat', {sun: 's.bin'})).toBe('piste');
    });
    it('keeps the sun layer with only the European sun file', () => {
        expect(resolveLayer('sun', {suneu: 'sun-eu.bin'})).toBe('sun');
    });
    // A pasted link or a hash change must write the layer it asks for into the address at once: the map's
    // moveend fires inside the handler, before React has rendered the new layer, and a reload in that gap
    // used to land on the piste layer.
    it('resolves the layer of a changed hash before the render', () => {
        expect(resolveLayer(parseHash('#14/47.2/12.69/sun')?.layer ?? 'piste', has)).toBe('sun');
        expect(resolveLayer(parseHash('#14/47.2/12.69/heat')?.layer ?? 'piste', has)).toBe('heat');
    });
});

describe('storedLayer', () => {
    it('remembers heat and sun as the start layer', () => {
        expect(storedLayer('heat')).toBe('heat');
        expect(storedLayer('sun')).toBe('sun');
        expect(storedLayer('piste')).toBe('piste');
        expect(storedLayer(null)).toBe('piste');
        expect(storedLayer('junk')).toBe('piste');
    });
});

describe('isSameView', () => {
    const cur = hashFor(14, 47.20313, 12.6865, 'heat');
    const pasted = (h: string) => parseHash(h)!;
    it('is the same view and layer', () => {
        expect(isSameView(pasted('#14/47.20313/12.68650/heat'), cur, 'heat')).toBe(true);
    });
    it('differs in centre, zoom or layer', () => {
        expect(isSameView(pasted('#14/47.20400/12.68650/heat'), cur, 'heat')).toBe(false);
        expect(isSameView(pasted('#13/47.20313/12.68650/heat'), cur, 'heat')).toBe(false);
        expect(isSameView(pasted('#14/47.20313/12.68650/sun'), cur, 'heat')).toBe(false);
        expect(isSameView(pasted('#14/47.20313/12.68650'), cur, 'heat')).toBe(true);
        expect(isSameView(pasted('#14/47.20313/12.68650/piste'), cur, 'heat')).toBe(false);
    });
    it('a link with no layer matches the piste layer', () => {
        expect(isSameView(pasted('#14/47.20313/12.68650'), hashFor(14, 47.20313, 12.6865, 'piste'), 'piste')).toBe(true);
    });
});
