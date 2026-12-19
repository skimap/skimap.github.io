// The studio's map: the published map (piste layer) with the unpublished changes drawn over it.
// The four studio layers sit above every layer buildStyle makes, so the selected track or section
// never ends up under other tracks, the steepness wash or the segment veil.
import {useEffect, useRef} from 'react'
import maplibregl, {GeoJSONSource, MapMouseEvent, type LayerSpecification, type StyleSpecification} from 'maplibre-gl'
import type {Feature, FeatureCollection, MultiPolygon, Polygon} from 'geojson'
import type {Lang} from '../i18n'
import {pickSegment} from '../map/segments'
import type {Manifest} from '../map/manifest'
import {buildStyle, trackFilters} from '../map/style'

const EMPTY: FeatureCollection = {type: 'FeatureCollection', features: []}
export const STUDIO_LAYERS = ['studio-preview', 'studio-hidden', 'studio-edited', 'studio-focus'] as const

/** The studio layers, bottom to top. Added after buildStyle's layers with no beforeId; focus is last. */
export function studioLayers(): LayerSpecification[] {
  const round = {'line-cap': 'round', 'line-join': 'round'} as const
  return [
    {id: 'studio-preview', type: 'line', source: 'studio-preview', layout: round,
      paint: {'line-color': '#0d4fb0', 'line-width': 3}},
    {id: 'studio-hidden', type: 'fill', source: 'studio-hidden', paint: {'fill-color': '#8a8f98', 'fill-opacity': 0.6}},
    {id: 'studio-edited', type: 'line', source: 'studio-edited', paint: {'line-color': '#0d4fb0', 'line-width': 2}},
    {id: 'studio-focus', type: 'line', source: 'studio-focus', layout: round,
      // A feature with `removed: true` is a part of the selected track the edits take away.
      paint: {'line-color': ['case', ['==', ['get', 'removed'], true], '#b3261e', '#ffb000'], 'line-width': 6}},
  ]
}

const shapes = (list: (Polygon | MultiPolygon)[]): FeatureCollection => ({
  type: 'FeatureCollection',
  features: list.map((geometry): Feature => ({type: 'Feature', properties: {}, geometry})),
})

/** buildStyle's piste style with the studio sources and layers added on top. */
export function studioStyle(m: Manifest, lang: Lang, hidden: number[], data: Partial<Record<typeof STUDIO_LAYERS[number], FeatureCollection>> = {}): StyleSpecification {
  const style = buildStyle(m, 'piste', lang, null, null, null, hidden)
  for (const id of STUDIO_LAYERS) style.sources[id] = {type: 'geojson', data: data[id] ?? EMPTY}
  style.layers = [...style.layers, ...studioLayers()]
  return style
}

interface Props {
  manifest: Manifest
  lang: Lang
  /** published descents to leave out (their changes are drawn by `preview`) */
  hiddenDescents: number[]
  preview: FeatureCollection
  /** the selected track or section: LineString and/or Polygon features */
  focus: FeatureCollection | null
  hiddenShapes: (Polygon | MultiPolygon)[]
  editedShapes: (Polygon | MultiPolygon)[]
  /** [west, south, east, north]; null leaves the view where it is */
  fit: [number, number, number, number] | null
  onSegment: (id: string) => void
  onPoint: (at: [number, number]) => void
}

export default function StudioMap(props: Props) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const latest = useRef(props)
  latest.current = props
  const applied = useRef<unknown[]>([])

  const dataOf = (p: Props) => ({
    'studio-preview': p.preview, 'studio-hidden': shapes(p.hiddenShapes),
    'studio-edited': shapes(p.editedShapes), 'studio-focus': p.focus ?? EMPTY,
  })

  useEffect(() => {
    const p = latest.current
    const map = new maplibregl.Map({
      container: container.current!, style: studioStyle(p.manifest, p.lang, p.hiddenDescents, dataOf(p)),
      center: [16.01, 47.85], zoom: 5, maxZoom: 18, dragRotate: false, pitchWithRotate: false,
      attributionControl: {compact: true},
    })
    mapRef.current = map
    applied.current = [p.manifest, p.lang]
    // Data that arrived before the style loaded was dropped: apply the latest once it has.
    map.on('load', () => {
      const q = latest.current
      for (const [id, data] of Object.entries(dataOf(q))) (map.getSource(id) as GeoJSONSource | undefined)?.setData(data)
      applyHidden(map, q.hiddenDescents)
    })
    map.on('click', (e: MapMouseEvent) => {
      const seg = map.getLayer('segments-hit') ? pickSegment(map.queryRenderedFeatures(e.point, {layers: ['segments-hit']})) : null
      if (seg !== null) latest.current.onSegment(seg)
      else latest.current.onPoint([e.lngLat.lng, e.lngLat.lat])
    })
    return () => { map.remove(); mapRef.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map || [props.manifest, props.lang].every((v, i) => v === applied.current[i])) return
    applied.current = [props.manifest, props.lang]
    map.setStyle(studioStyle(props.manifest, props.lang, props.hiddenDescents, dataOf(props)), {diff: true})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.manifest, props.lang])

  const applyHidden = (map: maplibregl.Map, hidden: number[]) => {
    if (!map.getLayer('descent-selected')) return
    for (const [id, filter] of Object.entries(trackFilters(null, hidden, []))) {
      if (map.getLayer(id)) map.setFilter(id, filter ?? null)
    }
  }
  useEffect(() => {
    if (mapRef.current) applyHidden(mapRef.current, props.hiddenDescents)
  }, [props.hiddenDescents])

  const sources: [typeof STUDIO_LAYERS[number], FeatureCollection][] = [
    ['studio-preview', props.preview], ['studio-hidden', shapes(props.hiddenShapes)],
    ['studio-edited', shapes(props.editedShapes)], ['studio-focus', props.focus ?? EMPTY]]
  useEffect(() => {
    const map = mapRef.current
    for (const [id, data] of sources) (map?.getSource(id) as GeoJSONSource | undefined)?.setData(data)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.preview, props.focus, props.hiddenShapes, props.editedShapes])

  useEffect(() => {
    if (props.fit) mapRef.current?.fitBounds(props.fit, {padding: 40, maxZoom: 16, duration: 0})
  }, [props.fit])

  return <div ref={container} className="absolute inset-0" data-testid="studio-map"/>
}
