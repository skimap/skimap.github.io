// The studio's map: the published map (piste layer) with the unpublished changes drawn over it.
// The four studio layers sit above every layer buildStyle makes, so the selected track or section
// never ends up under other tracks, the steepness wash or the segment veil.
import {useEffect, useMemo, useRef} from 'react'
import maplibregl, {GeoJSONSource, MapMouseEvent, type ExpressionSpecification, type LayerSpecification, type StyleSpecification} from 'maplibre-gl'
import type {Feature, FeatureCollection, MultiPolygon, Polygon} from 'geojson'
import type {Lang} from '../i18n'
import {pickSegment} from '../map/segments'
import type {Manifest} from '../map/manifest'
import {buildStyle, segmentFilters, trackFilters, visibleHighlight} from '../map/style'
import {LIFT_COLOR, PISTE_LEGEND} from '../legend'
import {CLIMB_CLASS} from './timelineModel'
import {featureTrackId, pickAt, type LastClick} from './pickTracks'

const REMOVED: ExpressionSpecification = ['==', ['get', 'removed'], true]
const REMOVED_GREY = '#8a8f98'
const PISTE_COLORS = PISTE_LEGEND.flatMap(g => g.items.map(i => i.color))
const EMPTY: FeatureCollection = {type: 'FeatureCollection', features: []}
export const STUDIO_LAYERS = ['studio-preview', 'studio-hidden', 'studio-edited', 'studio-focus', 'studio-scrub'] as const

/** The studio layers, bottom to top. Added after buildStyle's layers with no beforeId; the focus outline and its line are last. */
export function studioLayers(): LayerSpecification[] {
  const round = {'line-cap': 'round', 'line-join': 'round'} as const
  return [
    {id: 'studio-preview', type: 'line', source: 'studio-preview', layout: round,
      paint: {'line-color': '#0d4fb0', 'line-width': 3}},
    {id: 'studio-hidden', type: 'fill', source: 'studio-hidden', paint: {'fill-color': '#8a8f98', 'fill-opacity': 0.6}},
    {id: 'studio-edited', type: 'line', source: 'studio-edited', paint: {'line-color': '#0d4fb0', 'line-width': 2}},
    // The selected track: an outline below its line. A feature with `removed: true` is a part the edits take away.
    {id: 'studio-focus-outline', type: 'line', source: 'studio-focus', layout: round,
      paint: {'line-color': ['case', REMOVED, '#b3261e', '#ffb000'], 'line-width': 10}},
    // The line keeps its steepness colours (`c`: 0..7 the piste shades, 8 climbing, dashed); a removed part is grey.
    {id: 'studio-focus-line', type: 'line', source: 'studio-focus', layout: round,
      paint: {'line-color': ['case', REMOVED, REMOVED_GREY,
        ['match', ['get', 'c'], ...PISTE_COLORS.flatMap((col, i) => [i, col]), LIFT_COLOR] as unknown as ExpressionSpecification],
      'line-dasharray': ['case', ['==', ['get', 'c'], CLIMB_CLASS], ['literal', [2, 1.2]], ['literal', [1, 0]]],
      'line-width': 4}},
    // The point the timeline's scrub line stands on.
    {id: 'studio-scrub', type: 'circle', source: 'studio-scrub',
      paint: {'circle-radius': 7, 'circle-color': '#ffffff', 'circle-stroke-color': '#1d73d8', 'circle-stroke-width': 3}},
  ]
}

const scrubPoint = (at: [number, number] | null | undefined): FeatureCollection => at
  ? {type: 'FeatureCollection', features: [{type: 'Feature', properties: {}, geometry: {type: 'Point', coordinates: at}}]} : EMPTY

const shapes = (list: (Polygon | MultiPolygon)[]): FeatureCollection => ({
  type: 'FeatureCollection',
  features: list.map((geometry): Feature => ({type: 'Feature', properties: {}, geometry})),
})

/** The section filters for this map: all but the hit layer's, so a hidden section can still be opened and shown again. */
const studioSegmentFilters = (hidden: string[]) =>
  Object.entries(segmentFilters(null, hidden)).filter(([id]) => id !== 'segments-hit')

/** buildStyle's piste style with the studio sources and layers added on top. */
export function studioStyle(m: Manifest, lang: Lang, hidden: number[], data: Partial<Record<typeof STUDIO_LAYERS[number], FeatureCollection>> = {},
  hiddenSegments: string[] = []): StyleSpecification {
  const style = buildStyle(m, 'piste', lang, null, null, null, hidden, [], false, {runs: false, lifts: false}, hiddenSegments, true)
  const hit = style.layers.find(l => l.id === 'segments-hit') as {filter?: unknown} | undefined
  if (hit) delete hit.filter
  for (const id of STUDIO_LAYERS) style.sources[id] = {type: 'geojson', data: data[id] ?? EMPTY}
  style.layers = [...style.layers, ...studioLayers()]
  return style
}

interface Props {
  manifest: Manifest
  lang: Lang
  /** published descents to leave out (their changes are drawn by `preview`) */
  hiddenDescents: number[]
  /** section ids hidden since the build */
  hiddenSegments: string[]
  preview: FeatureCollection
  /** the selected track or section: LineString and/or Polygon features */
  focus: FeatureCollection | null
  /** the point under the timeline's scrub line, as [lon, lat] */
  scrub?: [number, number] | null
  hiddenShapes: (Polygon | MultiPolygon)[]
  editedShapes: (Polygon | MultiPolygon)[]
  /** [west, south, east, north]; null leaves the view where it is */
  fit: [number, number, number, number] | null
  /** With the Select tool a click on a track picks it (several where they overlap) before it can open a section */
  pick: boolean
  /** the track each published descent came from */
  trackOf: ReadonlyMap<number, string>
  /** the track whose entry in the pick list is under the pointer: drawn lit */
  hoverId: string | null
  /** the tracks under a click, and which of them to select; none when the click found no track */
  onPick: (ids: string[], index: number) => void
  onSegment: (id: string) => void
  onPoint: (at: [number, number]) => void
}

export default function StudioMap(props: Props) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const latest = useRef(props)
  latest.current = props
  const applied = useRef<unknown[]>([])
  const lastClick = useRef<LastClick | null>(null)
  const litRef = useRef<number[]>([])

  const dataOf = (p: Props) => ({
    'studio-preview': p.preview, 'studio-hidden': shapes(p.hiddenShapes),
    'studio-edited': shapes(p.editedShapes), 'studio-focus': p.focus ?? EMPTY, 'studio-scrub': scrubPoint(p.scrub),
  })

  useEffect(() => {
    const p = latest.current
    const map = new maplibregl.Map({
      container: container.current!, style: studioStyle(p.manifest, p.lang, p.hiddenDescents, dataOf(p), p.hiddenSegments),
      center: [16.01, 47.85], zoom: 5, maxZoom: 18, dragRotate: false, pitchWithRotate: false,
      attributionControl: {compact: true},
    })
    mapRef.current = map
    applied.current = [p.manifest, p.lang]
    // Data that arrived before the style loaded was dropped: apply the latest once it has.
    map.on('load', () => {
      const q = latest.current
      for (const [id, data] of Object.entries(dataOf(q))) (map.getSource(id) as GeoJSONSource | undefined)?.setData(data)
      applyHidden(map, q.hiddenDescents, litRef.current)
      applySections(map, q.hiddenSegments)
    })
    map.on('click', (e: MapMouseEvent) => {
      const q = latest.current
      if (q.pick) {
        const {x, y} = e.point
        const layers = ['studio-preview', 'descents-hit'].filter(id => map.getLayer(id))
        const found = map.queryRenderedFeatures([[x - 3, y - 3], [x + 3, y + 3]], {layers})
        const tracks = found.flatMap(f => { const id = featureTrackId(f.properties, q.trackOf); return id === null ? [] : [{id}] })
        const picked = pickAt(tracks, lastClick.current, x, y)
        lastClick.current = picked.ids.length ? {x, y, index: picked.index} : null
        q.onPick(picked.ids, picked.index)
        if (picked.ids.length) return
      }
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
    map.setStyle(studioStyle(props.manifest, props.lang, props.hiddenDescents, dataOf(props), props.hiddenSegments), {diff: true})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.manifest, props.lang])

  // The hovered pick-list entry: its published descents on the highlight layers, its edited line thicker.
  const lit = useMemo(() => {
    const ids = props.hoverId === null ? [] : [...props.trackOf].filter(([, track]) => track === props.hoverId).map(([d]) => d)
    return visibleHighlight(ids, props.hiddenDescents)
  }, [props.hoverId, props.trackOf, props.hiddenDescents])
  litRef.current = lit
  const applyHidden = (map: maplibregl.Map, hidden: number[], highlight: number[] = []) => {
    if (!map.getLayer('descent-selected')) return
    for (const [id, filter] of Object.entries(trackFilters(null, hidden, highlight))) {
      if (map.getLayer(id)) map.setFilter(id, filter ?? null)
    }
  }
  useEffect(() => {
    if (mapRef.current) applyHidden(mapRef.current, props.hiddenDescents, lit)
  }, [props.hiddenDescents, lit])
  const applySections = (map: maplibregl.Map, hidden: string[]) => {
    for (const [id, filter] of studioSegmentFilters(hidden)) if (map.getLayer(id)) map.setFilter(id, filter ?? null)
  }
  useEffect(() => {
    if (mapRef.current) applySections(mapRef.current, props.hiddenSegments)
  }, [props.hiddenSegments])
  useEffect(() => {
    const map = mapRef.current
    if (!map?.getLayer('studio-preview')) return
    const on: ExpressionSpecification = ['==', ['get', 'id'], props.hoverId ?? '']
    map.setPaintProperty('studio-preview', 'line-width', ['case', on, 7, 3])
    map.setPaintProperty('studio-preview', 'line-color', ['case', on, '#ffb000', '#0d4fb0'])
  }, [props.hoverId])

  const sources: [typeof STUDIO_LAYERS[number], FeatureCollection][] = [
    ['studio-preview', props.preview], ['studio-hidden', shapes(props.hiddenShapes)],
    ['studio-edited', shapes(props.editedShapes)], ['studio-focus', props.focus ?? EMPTY], ['studio-scrub', scrubPoint(props.scrub)]]
  useEffect(() => {
    const map = mapRef.current
    for (const [id, data] of sources) (map?.getSource(id) as GeoJSONSource | undefined)?.setData(data)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.preview, props.focus, props.hiddenShapes, props.editedShapes, props.scrub])

  useEffect(() => {
    if (props.fit) mapRef.current?.fitBounds(props.fit, {padding: 40, maxZoom: 16, duration: 0})
  }, [props.fit])

  return <div ref={container} className="absolute inset-0" data-testid="studio-map"/>
}
