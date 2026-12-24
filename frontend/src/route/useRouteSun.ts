// The sun data for planning: the sun block and the forecast of the ski area the route starts in.
import {useEffect, useRef, useState} from 'react'
import {tileUrl, type Manifest} from '../map/manifest'
import {ASSET_CACHE} from '../offline/areas'
import {findSun, type FoundBlock, type FoundSun} from '../sun/findSun'
import {loadForecast} from '../sun/forecast'
import type {SunBlock, SunDirectory, SunResortInfo} from '../sun/format'
import {RECENT_CACHE} from '../sun/recent'
import {sunField, type SunField} from '../sun/routeSun'
import {forecastStorage, openCache, savedSuns} from '../sun/sources'
import type {LatLon} from './graph'

/** none: the place has no sun data; failed: it could not be loaded. */
export type RouteSunStatus = 'off' | 'loading' | 'ready' | 'none' | 'failed'

const PAD_M = 500, M_PER_DEG = 111_195

/** The point is in the area's box, or within half a kilometre of it. */
export function holds(info: Pick<SunResortInfo, 'bbox'>, [lat, lon]: LatLon): boolean {
    const [w, s, e, n] = info.bbox
    const dLat = PAD_M / M_PER_DEG, dLon = dLat / Math.max(0.01, Math.cos(lat * Math.PI / 180))
    return lon >= w - dLon && lon <= e + dLon && lat >= s - dLat && lat <= n + dLat
}

/** The block of the area holding the point. The recorded resort nearest to it can be another valley's: then the
 *  European ski area there. Null when none has sun data. */
export async function blockFor(at: LatLon, find: (at: LatLon, europeOnly: boolean) => Promise<FoundSun | null>): Promise<FoundBlock | null> {
    for (const europeOnly of [false, true]) {
        const found = await find(at, europeOnly)
        const block = found?.block ? await found.block() : null
        if (block && holds(block.info, at)) return block
        if (!found || found.dir === 'eu') break
    }
    return null
}

// The files are the build's own, so one copy serves every plan.
const dirs = new Map<string, Promise<SunDirectory>>()
const blocks = new Map<string, Promise<SunBlock>>()

export function useRouteSun({manifest, enabled, at}: {manifest: Manifest; enabled: boolean; at: LatLon | null}): {status: RouteSunStatus; field: SunField | null} {
    const [state, setState] = useState<{status: RouteSunStatus; field: SunField | null}>({status: 'off', field: null})
    const field = useRef<SunField | null>(null)
    field.current = state.field
    const url = manifest.sun ? tileUrl(manifest, 'sun') : null
    const euUrl = manifest.suneu ? tileUrl(manifest, 'suneu') : null
    const on = enabled && at !== null
    const lat = at?.[0] ?? 0, lon = at?.[1] ?? 0
    useEffect(() => {
        if (!on || (!url && !euUrl)) return
        const here: LatLon = [lat, lon]
        if (field.current && holds(field.current.info, here)) return
        let stale = false
        setState({status: 'loading', field: null})
        const load = async () => {
            const net: typeof fetch = (...a) => fetch(...a)
            const deps = {fetch: net, cache: await openCache(ASSET_CACHE)}
            const kept = await openCache(RECENT_CACHE)
            const block = await blockFor(here, ([la, lo], europeOnly) =>
                findSun(la, lo, {url: europeOnly ? null : url, euUrl, deps, kept, saved: savedSuns, dirs, blocks}))
            if (stale) return
            if (!block) { setState({status: 'none', field: null}); return }
            // Without waiting for the forecast: the terrain alone already tells most of it.
            setState({status: 'ready', field: sunField(block, null)})
            const f = await loadForecast(block.info, {fetch: net, storage: forecastStorage(), now: Date.now}).catch(() => null)
            if (!stale && f?.forecast) setState({status: 'ready', field: sunField(block, f.forecast)})
        }
        load().catch(() => { if (!stale) setState({status: 'failed', field: null}) })
        return () => { stale = true }
    }, [on, lat, lon, url, euUrl])
    return enabled ? state : {status: 'off', field: null}
}
