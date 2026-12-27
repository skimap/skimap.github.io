import {describe, expect, it} from 'vitest'
import {projectFiles} from '../testSupport'
import {SOURCE as PREVIEW} from '../day/preview'
import {AREA_BUBBLES, hidePersonal, PERSONAL_SOURCES} from './snapshot'

function fakeMap(layers: {id: string; source?: string; seen?: string}[]) {
    const seen = new Map(layers.map(l => [l.id, l.seen]))
    return {seen, getStyle: () => ({layers}), getLayoutProperty: (id: string) => seen.get(id),
        setLayoutProperty: (id: string, _: string, v: string) => { seen.set(id, v) }}
}

describe('hidePersonal', () => {
    it('takes friends, routes and days off the picture, and puts them back', () => {
        const m = fakeMap([{id: 'land'}, {id: 'slopes', source: 'tracks'}, {id: 'live-dot', source: 'live'}, {id: 'route-ski', source: 'route', seen: 'visible'}, {id: 'old', source: 'meet', seen: 'none'}])
        const back = hidePersonal(m as never)
        expect(Object.fromEntries(m.seen)).toEqual({land: undefined, slopes: undefined, 'live-dot': 'none', 'route-ski': 'none', old: 'none'})
        back()
        expect(Object.fromEntries(m.seen)).toEqual({land: undefined, slopes: undefined, 'live-dot': 'visible', 'route-ski': 'visible', old: 'none'})
    })
    it('takes the bubbles of the ski areas off too when asked', () => {
        const m = fakeMap([{id: 'ski-areas-points', source: 'ski-areas'}, {id: 'slopes', source: 'tracks'}])
        hidePersonal(m as never, AREA_BUBBLES)()
        expect(m.seen.get('ski-areas-points')).toBe('visible')
        hidePersonal(m as never, AREA_BUBBLES)
        expect(Object.fromEntries(m.seen)).toEqual({'ski-areas-points': 'none', slopes: undefined})
    })
    it('leaves the ski day on the picture of that day', () => {
        const m = fakeMap([{id: 'day-preview-line', source: 'day-preview'}, {id: 'live-dot', source: 'live'}])
        hidePersonal(m as never, [], ['day-preview'])
        expect(Object.fromEntries(m.seen)).toEqual({'day-preview-line': undefined, 'live-dot': 'none'})
    })
    it('knows every source that the app adds to the map by itself', () => {
        const added = projectFiles('src').filter(([p]) => !p.startsWith('src/studio/') && !/\.test\./.test(p))
            .flatMap(([, text]) => [...text.matchAll(/\.addSource\(('([^']+)'|\w+)/g)].map(m => m[2] ?? PREVIEW))
        expect(added.length).toBeGreaterThan(5)
        for (const s of added) expect(PERSONAL_SOURCES).toContain(s)
    })
})
