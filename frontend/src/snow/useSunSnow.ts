// The slope under a tapped run of the Sun view, so that its card says the same about the snow as the slope's own card.
import {useEffect, useMemo, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {loadSegmentStats, type SegmentStats} from '../map/segments'
import type {SunTap} from '../map/tapRun'
import {useSegmentLines} from '../status/useSegmentLines'
import {runPlace, sectionPlace, type SnowPlace} from './snow'

/** `slope`: a slope with a card of its own is there, so skiers can say what its snow is like. */
export interface SunSnow { place: SnowPlace; slope: boolean }

/** null: nothing to ask about; 'wait': the section's numbers are on their way. `aspect`: of the run, for where no slope is. */
export function useSunSnow({map, tap, statsUrl, aspect, recorded, hidden}: {
  map: maplibregl.Map | null; tap: SunTap | null; statsUrl: string | undefined; aspect: number | null
  /** The switch of the recorded sections, and those taken off the map: without its section a run is an official one. */
  recorded: boolean; hidden: string[]
}): SunSnow | 'wait' | null {
  const run = tap?.run ?? null
  const under = run && 'segment' in run ? run.segment : run && 'estimate' in run && recorded ? run.estimate.seg ?? null : null
  const segment = under !== null && statsUrl && !hidden.includes(under) ? under : null
  const lines = useSegmentLines(map, segment)
  const [stats, setStats] = useState<{of: string; s: SegmentStats | null} | null>(null)
  useEffect(() => {
    if (segment === null || !statsUrl) return
    let live = true
    const got = (s: SegmentStats | null) => { if (live) setStats({of: segment, s}) }
    loadSegmentStats(statsUrl).then(all => got(all[segment] ?? null), () => got(null))
    return () => { live = false }
  }, [segment, statsUrl])
  return useMemo(() => {
    if (!tap) return null
    if (segment !== null) {
      if (stats?.of !== segment) return 'wait'
      if (stats.s) return {place: sectionPlace(segment, stats.s, lines, tap.at), slope: true}
    }
    if (run && 'estimate' in run && run.estimate.id) return {place: runPlace(run.estimate, tap.at), slope: true}
    return {place: {at: tap.at, run: 'sun', aspect, slope: null}, slope: false}
  }, [tap, run, segment, stats, lines, aspect])
}
