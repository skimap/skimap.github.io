import {useCallback, useEffect, useRef, useState, type MutableRefObject} from 'react'
import type {useLive} from './GroupControl'
import type {Manifest} from '../map/manifest'
import {tileUrl} from '../map/manifest'
import {loadRoutes, type LatLon, type RouteGraph} from '../route/graph'
import {computeEta, planner} from '../live/eta'
import {nextBanner, type Banner, type BannerMemory} from '../live/meetLogic'

const FRESH: BannerMemory = {seen: null, at: null}

/** The phone's side of a meeting point: ETAs for the group (computed here, once per post) and the "set or moved" banner. */
export function useMeet(a: {
  live: ReturnType<typeof useLive>; manifest: Manifest
  following: boolean; followTo: LatLon | null
  progress: MutableRefObject<{timeLeft: number; at: number} | null>
}): {banner: Banner | null; dismissBanner: () => void} {
  const {live, manifest, following, followTo, progress} = a
  const {meet, members, me, status, setEtaSource} = live
  const [graph, setGraph] = useState<RouteGraph | null>(null)
  const [banner, setBanner] = useState<Banner | null>(null)
  const memory = useRef<BannerMemory>(FRESH)

  // The routes data is only needed for ETAs, so it is loaded only while a meeting point exists.
  const hasMeet = !!meet
  const hasRoutes = !!manifest.routes
  useEffect(() => {
    if (!hasMeet || !hasRoutes) { setGraph(null); return }
    let stale = false
    loadRoutes(tileUrl(manifest, 'routes')).then(g => { if (!stale) setGraph(g) }, () => { if (!stale) setGraph(null) })
    return () => { stale = true }
  }, [hasMeet, hasRoutes, manifest])

  useEffect(() => {
    setEtaSource((m, fix, now) => computeEta({
      meet: m, fix, now, planner: graph ? planner(graph) : null,
      following: following && followTo && progress.current ? {to: followTo, ...progress.current} : null,
    }))
    return () => setEtaSource(null)
  }, [setEtaSource, graph, following, followTo, progress])

  // A dropped connection keeps what was seen; leaving the group forgets it.
  useEffect(() => {
    if (status !== 'sharing' && status !== 'offline') { memory.current = FRESH; setBanner(null) }
  }, [status])

  useEffect(() => {
    const r = nextBanner(memory.current, meet, members, me, following ? followTo : null)
    memory.current = r.memory
    if (r.banner) setBanner(r.banner)
    else if (meet === null) setBanner(null)
  }, [meet, members]) // eslint-disable-line react-hooks/exhaustive-deps

  const dismissBanner = useCallback(() => setBanner(null), [])
  return {banner, dismissBanner}
}
