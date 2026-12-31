// Is the phone at the slope? It finds out itself, and the answer goes nowhere.
import {useCallback, useEffect, useState} from 'react'
import {locate, positionFeed, recentFix} from '../map/position'
import {metres, NEAR_M} from './snow'

/** ask: the phone has not said yet whether we may know its place. */
export type Near = 'here' | 'away' | 'ask' | 'no'

/** `find` asks for the position, after a tap. Quietly it is read only where that is allowed already. */
export function useNear(at: [number, number]): {near: Near | null; asked: boolean; find: () => void} {
  const [near, setNear] = useState<Near | null>(null)
  const [asked, setAsked] = useState(false)
  const [lat, lon] = at
  const look = useCallback((me: [number, number]) => setNear(metres(me, [lat, lon]) <= NEAR_M ? 'here' : 'away'), [lat, lon])
  useEffect(() => {
    let live = true
    setAsked(false)
    const off = positionFeed.subscribe(f => look([f.at[0], f.at[1]]))
    void (async () => {
      const known = recentFix()
      if (known) return look(known)
      if (!navigator.geolocation) return setNear('no')
      const state = await navigator.permissions?.query({name: 'geolocation'}).then(p => p.state, () => 'prompt' as const) ?? 'prompt'
      if (!live) return
      if (state !== 'granted') return setNear(state === 'denied' ? 'no' : 'ask')
      const me = await locate().catch(() => null)
      if (live) { if (me) look(me); else setNear('away') }
    })()
    return () => { live = false; off() }
  }, [look])
  const find = useCallback(() => { setAsked(true); locate().then(look, () => setNear('no')) }, [look])
  return {near, asked, find}
}
