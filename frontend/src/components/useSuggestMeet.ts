import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import type {useLive} from './useLive'
import type {Manifest} from '../map/manifest'
import type {LatLon} from '../route/graph'
import {useRouteGraph} from '../route/useRouteGraph'
import {paced, type Pace} from '../day/pace'
import {seenAt, suggestMeet, type Suggestion} from '../live/suggest'

/** "Where shall we meet?": the routes data is loaded when it is asked, and the answer comes once. `open`: the friends
 *  window is on top; closing it ends the question. `ask` is absent while no friend can be seen. */
export function useSuggestMeet(a: {
  live: ReturnType<typeof useLive>; manifest: Manifest; open: boolean; noLifts: () => boolean; pace: Pace | null
  onFound: (s: Suggestion, noLifts: boolean) => void; onNone: (failed: boolean) => void
}): {ask: (() => void) | undefined; asking: boolean} {
  const {live: {members, me, elapsed, canMeet}, manifest, open, noLifts, pace, onFound, onNone} = a
  const [asking, setAsking] = useState(false)
  const again = useRef(false)
  const at = useMemo(() => members.map(m => seenAt(m, elapsed)).filter((p): p is LatLon => p !== null), [members, elapsed])
  const {graph, failed} = useRouteGraph(manifest, asking, null, null, at)

  useEffect(() => { if (!open) setAsking(false) }, [open])
  useEffect(() => {
    if (!asking) return
    // a failure from the last time is not this time's answer
    const old = again.current && failed
    again.current = false
    if (old || (!graph && !failed)) return
    setAsking(false)
    const none = noLifts()
    const s = graph && suggestMeet(graph, members, {noLifts: none, elapsed, mine: {id: me, graph: paced(graph, pace)}})
    if (s) onFound(s, none); else onNone(!graph)
  }, [asking, graph, failed]) // eslint-disable-line react-hooks/exhaustive-deps

  const ask = useCallback(() => { again.current = true; setAsking(true) }, [])
  return {ask: canMeet && at.length > 1 ? ask : undefined, asking}
}
