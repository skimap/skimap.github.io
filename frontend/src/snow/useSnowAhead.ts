// The weather of the ski area on the map is on its way before a slope there is tapped.
import {useEffect} from 'react'
import type maplibregl from 'maplibre-gl'
import {FAR_ZOOM} from '../resort/zoomedIn'
import {snowAhead} from './snow'

/** `area`: the map shows a ski area. Elsewhere, and zoomed out, the server is told nothing. */
export function useSnowAhead(map: maplibregl.Map | null, area: boolean): void {
  useEffect(() => {
    if (!map || !area) return
    const look = () => { if (map.getZoom() >= FAR_ZOOM) { const c = map.getCenter(); void snowAhead([c.lat, c.lng]) } }
    look()
    map.on('moveend', look)
    return () => { map.off('moveend', look) }
  }, [map, area])
}
