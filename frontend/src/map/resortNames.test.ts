import {describe, expect, it} from 'vitest'
import {areaFeatures, resortNameLayers, shortName} from './resortNames'

describe('the name of a ski area on the map', () => {
    it('is the first of several', () => {
        expect(shortName('Val Gardena, Gröden, Gherdëina')).toBe('Val Gardena')
        expect(shortName('Kaprun - Kitzsteinhorn/Maiskogel')).toBe('Kaprun - Kitzsteinhorn/Maiskogel')
    })
    it('is the first one in Latin letters where there is one', () => {
        expect(shortName('Ски Центар Михајово, Ski Center Mihajlovo')).toBe('Ski Center Mihajlovo')
        expect(shortName('Кант')).toBe('Кант')
        expect(shortName('Åre')).toBe('Åre')
    })
    it('is not split inside brackets', () => {
        expect(shortName('Alpe (Nord, Süd), Alp')).toBe('Alpe (Nord, Süd)')
    })
    it('is not written for a lift pass over many areas', () => {
        const {features} = areaFeatures([{name: 'Ski amadé', at: [47.3, 13.4], pass: true}, {name: 'Hochkar', at: [47.7, 14.9]}])
        expect(features.map(f => f.properties)).toEqual([{}, {label: 'Hochkar'}])
        expect(features[1].geometry.coordinates).toEqual([14.9, 47.7])
    })
})

describe('the layers of the names', () => {
    const [others, recorded] = resortNameLayers(true) as any[]
    it('write the recorded ones on top, so they win a place where both want it', () => {
        expect([others.id, recorded.id]).toEqual(['resort-names', 'ski-areas-names'])
        expect(others.layout['text-size']).toBeLessThan(recorded.layout['text-size'])
    })
    it('begin at zoom 10 of the address bar for the others, and end with the circles at 14', () => {
        expect(others.minzoom).toBe(9)
        expect(recorded.minzoom).toBeUndefined()
        for (const l of [others, recorded]) {
            expect(l.maxzoom).toBe(13)
            expect(l.paint['text-opacity'].slice(-2)).toEqual([13, 0])
        }
    })
    it('are light on the dark map', () => {
        const dark = resortNameLayers(false) as any[]
        for (const [i, l] of [others, recorded].entries()) expect(dark[i].paint['text-color']).not.toBe(l.paint['text-color'])
    })
})
