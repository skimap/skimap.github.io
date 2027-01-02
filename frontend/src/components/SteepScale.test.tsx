import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {PISTE_LEGEND} from '../legend'
import {scaleTop, SteepScale} from './SteepScale'

const draw = (avg: number | null, max: number | null, rough = false) => renderToStaticMarkup(<SteepScale avg={avg} max={max} rough={rough}/>)
const text = (h: string) => h.replace(/<[^>]*>/g, '')
const at = (h: string, mark: string) => Number(new RegExp(`data-testid="${mark}"[^>]*left:([\\d.]+)%`).exec(h)?.[1])
const sides = (h: string) => [...h.matchAll(/data-side="(\w+)"/g)].map(m => m[1])

describe('the scale of the steepness', () => {
    it('says each number with its word, the average first', () => {
        expect(text(draw(32, 46))).toBe('átlag 32%legmere\u00ADdekebb 46%')
        expect(text(draw(32, 46, true))).toContain('≈32%')
    })
    it('points at both on the bar, and ends at 60 or, for a very steep part, at 100', () => {
        expect(scaleTop(58)).toBe(60)
        const h = draw(30, 45)
        expect([at(h, 'mark-avg'), at(h, 'mark-max')]).toEqual([50, 75])
        const steep = draw(30, 80)
        expect([at(steep, 'mark-avg'), at(steep, 'mark-max')]).toEqual([30, 80])
        expect(at(draw(-2, 10), 'mark-avg')).toBe(0)
        expect(at(draw(40, 120), 'mark-max')).toBe(100)
    })
    it('puts a word on the side with more room', () => {
        expect(sides(draw(10, 50))).toEqual(['right', 'left'])
    })
    it('has the colours of the map, and they fill the bar', () => {
        for (const max of [40, 90]) {
            const spans = [...draw(20, max).matchAll(/background:(#\w+);width:([\d.]+)%/g)]
            expect(spans.map(m => m[1])).toEqual(PISTE_LEGEND.flatMap(g => g.items.map(i => i.color)))
            expect(spans.reduce((n, m) => n + Number(m[2]), 0)).toBeCloseTo(100)
        }
    })
    it('has no steepest part where there is none, and a dash without numbers', () => {
        expect(draw(4, null)).not.toContain('mark-max')
        expect(text(draw(4, null))).toBe('átlag 4%')
        expect(text(draw(null, null))).toBe('átlag –')
        expect(draw(null, null)).not.toContain('mark-avg')
    })
})
