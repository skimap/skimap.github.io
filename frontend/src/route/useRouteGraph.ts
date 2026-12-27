// The route graph for the points in play: routes.json (tracked resorts) plus the area files of the
// European areas the two points (and any more) are in, merged. Nothing loads until `enabled`.
import {useEffect, useMemo, useState} from 'react'
import {areaFileUrl, areasAt, mergeGraphs, parseIndex, type AreaIndex} from './areaRoutes'
import {loadRoutes, type LatLon, type RouteGraph} from './graph'
import {tileUrl, type Manifest} from '../map/manifest'
import {paced, type Pace} from '../day/pace'

interface Base { routes: RouteGraph | null; index: AreaIndex | null; failed: boolean }
interface Loaded { key: string; graphs: RouteGraph[]; failed: boolean }

const indexCache = new Map<string, Promise<AreaIndex>>()

function loadIndex(url: string): Promise<AreaIndex> {
    let p = indexCache.get(url)
    if (!p) {
        p = (async () => {
            const res = await fetch(url)
            if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
            return parseIndex(await res.json())
        })()
        indexCache.set(url, p)
        p.catch(() => indexCache.delete(url))
    }
    return p
}

/** The area file hash of the smallest box holding the point, or null. */
function hashAt(index: AreaIndex | null, p: LatLon | null): string | null {
    return index && p ? areasAt(index, p)[0]?.hash ?? null : null
}

export function useRouteGraph(manifest: Manifest, enabled: boolean, a: LatLon | null, b: LatLon | null, more: LatLon[] = [], pace: Pace | null = null):
    {graph: RouteGraph | null; loading: boolean; failed: boolean} {
    const [base, setBase] = useState<Base | null>(null)
    const [loaded, setLoaded] = useState<Loaded | null>(null)

    useEffect(() => {
        if (!enabled || (!manifest.routes && !manifest.routeseu)) return
        let stale = false
        // asked again after a failure: it is loading, not failed
        setBase(x => x?.failed ? null : x)
        setLoaded(x => x?.failed ? null : x)
        const routes = manifest.routes ? loadRoutes(tileUrl(manifest, 'routes')) : Promise.resolve(null)
        const index = manifest.routeseu ? loadIndex(tileUrl(manifest, 'routeseu')) : Promise.resolve(null)
        Promise.allSettled([routes, index]).then(([r, i]) => {
            if (stale) return
            const gotRoutes = r.status === 'fulfilled' ? r.value : null
            const gotIndex = i.status === 'fulfilled' ? i.value : null
            // routes.json failing fails the data; a missing index only costs the area files.
            const failed = r.status === 'rejected' || (i.status === 'rejected' && !gotRoutes)
            setBase({routes: gotRoutes, index: gotIndex, failed})
        })
        return () => { stale = true }
    }, [enabled, manifest])

    // Keyed on the joined hashes, so a point moving inside its area (each GPS fix) neither reloads nor re-merges.
    const index = base?.index ?? null
    const key = [...new Set([a, b, ...more].map(p => hashAt(index, p)).filter((x): x is string => !!x))].join(',')
    const hashes = useMemo(() => key ? key.split(',') : [], [key])

    useEffect(() => {
        if (!base || base.failed || !hashes.length) return
        let stale = false
        Promise.allSettled(hashes.map(h => loadRoutes(areaFileUrl(manifest, h)))).then(rs => {
            if (stale) return
            setLoaded({
                key, failed: rs.some(r => r.status === 'rejected'),
                graphs: rs.flatMap(r => r.status === 'fulfilled' ? [r.value] : []),
            })
        })
        return () => { stale = true }
    }, [base, hashes, key, manifest])

    const plain = useMemo(() => {
        if (!base) return {graph: null, loading: enabled, failed: false}
        if (base.failed) return {graph: null, loading: false, failed: true}
        if (hashes.length === 0) return {graph: mergeGraphs(base.routes ? [base.routes] : []), loading: false, failed: false}
        if (!loaded || loaded.key !== key) return {graph: null, loading: true, failed: false}
        if (loaded.failed) return {graph: null, loading: false, failed: true}
        return {graph: mergeGraphs([...(base.routes ? [base.routes] : []), ...loaded.graphs]), loading: false, failed: false}
    }, [base, loaded, hashes, key, enabled])
    // at the person's own speed
    return useMemo(() => plain.graph && pace ? {...plain, graph: paced(plain.graph, pace)} : plain, [plain, pace])
}
