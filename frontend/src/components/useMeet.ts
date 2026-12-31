import {useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject} from 'react'
import type {useLive} from './useLive'
import type {Manifest} from '../map/manifest'
import type {LatLon, RouteGraph} from '../route/graph'
import {groomed} from '../route/ways'
import {useRouteGraph} from '../route/useRouteGraph'
import {computeEta, planner} from '../live/eta'
import type {Pace} from '../day/pace'
import {nextBanner, type Banner, type BannerMemory} from '../live/meetLogic'

const NOBODY: LatLon[] = []
const FRESH: BannerMemory = {seen: null, at: null}

/** The phone's side of a meeting point: ETAs for the group (computed here, once per post) and the "set or moved" banner. */
export function useMeet(a: {
  live: ReturnType<typeof useLive>; manifest: Manifest
  following: boolean; followTo: LatLon | null
  progress: MutableRefObject<{timeLeft: number; at: number} | null>
  pace: Pace | null
}): {banner: Banner | null; dismissBanner: () => void; graph: RouteGraph | null} {
  const {live, manifest, following, followTo, progress, pace} = a
  const {meet, members, me, status, setEtaSource} = live
  const [banner, setBanner] = useState<Banner | null>(null)
  const memory = useRef<BannerMemory>(FRESH)

  // The routes data is only needed for ETAs, so it is loaded only while a meeting point exists:
  // routes.json and the area files at this phone and at the meeting point.
  const mine = members.find(m => m.id === me)
  const person = useMemo<LatLon | null>(() => mine && mine.lat !== null && mine.lon !== null ? [mine.lat, mine.lon] : null, [mine?.lat, mine?.lon]) // eslint-disable-line react-hooks/exhaustive-deps
  const place = useMemo<LatLon | null>(() => meet ? [meet.lat, meet.lon] : null, [meet?.lat, meet?.lon]) // eslint-disable-line react-hooks/exhaustive-deps
  const {graph} = useRouteGraph(manifest, !!meet, person, place, NOBODY, pace)

  useEffect(() => {
    setEtaSource((m, fix, now, way) => computeEta({
      meet: m, way, fix, now, planner: graph ? planner(m.split ? groomed(graph) : graph) : null,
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
  return {banner, dismissBanner, graph}
}
