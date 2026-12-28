import {useEffect, useState} from 'react'
import type maplibregl from 'maplibre-gl'

const NONE: string[] = []
/** The least part of a section's length that has to lie on one run for the section to be that run. */
const MOST = 0.6

const lengthOf = (c: number[][]): number => {
    const kLon = c.length ? Math.cos(c[0][1] * Math.PI / 180) : 1
    return c.slice(1).reduce((sum, p, i) => sum + Math.hypot((p[0] - c[i][0]) * kLon, p[1] - c[i][1]), 0)
}

/** The official run that a recorded section lies on, by the map's loaded tiles: `eu_covered` of europe.pmtiles names the
 *  section that covers each stretch. Undefined while there are no such tiles; none where a second run takes too much of the
 *  section, because the two can differ in what is reported about them. */
export function linesUnder(map: Pick<maplibregl.Map, 'getSource' | 'querySourceFeatures'>, segment: string): string[] | undefined {
    if (!map.getSource('europe')) return undefined
    const long = new Map<string, number>()
    for (const {properties, geometry} of map.querySourceFeatures('europe', {sourceLayer: 'eu_covered', filter: ['==', ['get', 'seg'], segment]})) {
        const id: unknown = properties?.id
        if (typeof id !== 'string') continue
        const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.type === 'MultiLineString' ? geometry.coordinates : []
        long.set(id, (long.get(id) ?? 0) + lines.reduce((sum, l) => sum + lengthOf(l), 0))
    }
    const all = [...long.values()].reduce((a, b) => a + b, 0)
    return all > 0 ? [...long].filter(([, m]) => m >= all * MOST).map(([id]) => id) : undefined
}

/** The same for the section whose card is open: looked for again once the map stands still, as its tiles may still be
 *  on their way. */
export function useSegmentLines(map: maplibregl.Map | null, segment: string | null): string[] {
    const [lines, setLines] = useState<{of: string; ids: string[]} | null>(null)
    useEffect(() => {
        if (!map || segment === null) return
        const look = () => {
            const ids = linesUnder(map, segment)
            if (ids) setLines({of: segment, ids})
        }
        map.on('idle', look)
        look()
        return () => { map.off('idle', look) }
    }, [map, segment])
    return lines?.of === segment ? lines.ids : NONE
}
