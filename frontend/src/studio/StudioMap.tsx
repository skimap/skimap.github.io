// The studio's map: the published map (piste layer) with the unpublished changes drawn over it.
// The four studio layers sit above every layer buildStyle makes, so the selected track or section
// never ends up under other tracks, the steepness wash or the segment veil.
import {useEffect, useMemo, useRef} from 'react'
import maplibregl, {GeoJSONSource, MapMouseEvent, type ExpressionSpecification, type LayerSpecification, type StyleSpecification} from 'maplibre-gl'
import type {Feature, FeatureCollection, MultiPolygon, Polygon} from 'geojson'
import type {Lang} from '../i18n'
import {startCollapsed} from '../map/attribution'
import {pickSegment} from '../map/segments'
import type {Manifest} from '../map/manifest'
import {buildStyle, segmentFilters, trackFilters, visibleHighlight} from '../map/style'
import {LIFT_COLOR, PISTE_LEGEND} from '../legend'
import {CLIMB_CLASS} from './timelineModel'
import {featureTrackId, pickAt, type LastClick} from './pickTracks'
import {tapOrder} from './removedParts'

const REMOVED: ExpressionSpecification = ['==', ['get', 'removed'], true]
const CHOSEN: ExpressionSpecification = ['==', ['get', 'chosen'], true]
const IS_LIFT: ExpressionSpecification = ['==', ['get', 'why'], 'lift']
const REMOVED_GREY = '#8a8f98'
const PISTE_COLORS = PISTE_LEGEND.flatMap(g => g.items.map(i => i.color))
const EMPTY: FeatureCollection = {type: 'FeatureCollection', features: []}
export const STUDIO_LAYERS = ['studio-preview', 'studio-hidden', 'studio-edited', 'studio-removed', 'studio-focus', 'studio-scrub'] as const

/** The studio layers, bottom to top. Added after buildStyle's layers with no beforeId; the focus outline and its line are last. */
export function studioLayers(): LayerSpecification[] {
  const round = {'line-cap': 'round', 'line-join': 'round'} as const
  return [
    {id: 'studio-preview', type: 'line', source: 'studio-preview', layout: round,
      paint: {'line-color': '#0d4fb0', 'line-width': 3}},
    {id: 'studio-hidden', type: 'fill', source: 'studio-hidden', paint: {'fill-color': '#8a8f98', 'fill-opacity': 0.6}},
    {id: 'studio-edited', type: 'line', source: 'studio-edited', paint: {'line-color': '#0d4fb0', 'line-width': 2}},
    // What the cleaning took off the selected ski day: lifts lighter and below the rest, the chosen part blue.
    {id: 'studio-removed-outline', type: 'line', source: 'studio-removed', layout: round,
      paint: {'line-color': '#ffffff', 'line-width': ['case', CHOSEN, 10, 6], 'line-opacity': 0.85}},
    {id: 'studio-removed', type: 'line', source: 'studio-removed', layout: {'line-join': 'round', 'line-sort-key': ['case', CHOSEN, 2, IS_LIFT, 0, 1]},
      paint: {'line-color': ['case', CHOSEN, '#1d73d8', IS_LIFT, '#9a9fa8', '#474c55'], 'line-width': ['case', CHOSEN, 5, 3.5], 'line-dasharray': [1.6, 1.2]}},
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

export interface Padding { top: number; right: number; bottom: number; left: number }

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
  /** what the cleaning took off the selected ski day (removedLines) */
  removed?: FeatureCollection | null
  /** the point under the timeline's scrub line, as [lon, lat] */
  scrub?: [number, number] | null
  hiddenShapes: (Polygon | MultiPolygon)[]
  editedShapes: (Polygon | MultiPolygon)[]
  /** [west, south, east, north]; null leaves the view where it is */
  fit: [number, number, number, number] | null
  /** what covers the map's edges, asked when the view is fitted */
  padding: () => Padding
  /** a new value fits the view again, unless the person has moved the map since */
  refit: number
  /** true: a click picks a track (several where they overlap); false: it opens a slope section */
  pick: boolean
  /** a click on the selected track is a point on it, for its trim and cuts */
  edit: boolean
  /** the track each published descent came from */
  trackOf: ReadonlyMap<number, string>
  /** tracks to draw lit: the ticked ones, or the pick list's entry under the pointer */
  lit: string[]
  /** the tracks under a click, and which of them to select; none when the click found no track */
  onPick: (ids: string[], index: number) => void
  onSegment: (id: string) => void
  onPoint: (at: [number, number]) => void
  /** a tap on a removed part, by its place in the list */
  onRemoved?: (index: number) => void
}

/** The padding cut back where it would leave less than a strip of the map to fit into (MapLibre then does nothing). */
export function within(p: Padding, width: number, height: number, least = 80): Padding {
  const x = Math.min(1, Math.max(0, width - least) / (p.left + p.right)), y = Math.min(1, Math.max(0, height - least) / (p.top + p.bottom))
  return {left: p.left * x, right: p.right * x, top: p.top * y, bottom: p.bottom * y}
}

/** A map of the studio. Its credits are at the top, as the card or the sheet lies over the bottom. */
export function newStudioMap(container: HTMLElement, style: StyleSpecification): maplibregl.Map {
  const map = new maplibregl.Map({container, style, center: [16.01, 47.85], zoom: 5, maxZoom: 18, dragRotate: false, pitchWithRotate: false, attributionControl: false})
  map.addControl(new maplibregl.AttributionControl({compact: true}), 'top-right')
  startCollapsed(map.getContainer(), close => {
    for (const ev of ['dragstart', 'click'] as const) map.on(ev, close)
    return () => { for (const ev of ['dragstart', 'click'] as const) map.off(ev, close) }
  })
  return map
}

export default function StudioMap(props: Props) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const latest = useRef(props)
  latest.current = props
  const applied = useRef<unknown[]>([])
  const lastClick = useRef<LastClick | null>(null)
  const lastRemoved = useRef<LastClick | null>(null)
  const litRef = useRef<number[]>([])
  /** the person moved the map since it was last fitted */
  const moved = useRef(false)

  const dataOf = (p: Props) => ({
    'studio-preview': p.preview, 'studio-hidden': shapes(p.hiddenShapes),
    'studio-edited': shapes(p.editedShapes), 'studio-removed': p.removed ?? EMPTY, 'studio-focus': p.focus ?? EMPTY, 'studio-scrub': scrubPoint(p.scrub),
  })

  useEffect(() => {
    const p = latest.current
    const map = newStudioMap(container.current!, studioStyle(p.manifest, p.lang, p.hiddenDescents, dataOf(p), p.hiddenSegments))
    for (const type of ['dragstart', 'zoomstart'] as const) map.on(type, e => { if (e.originalEvent) moved.current = true })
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
      const {x, y} = e.point
      const reach = window.matchMedia('(pointer: coarse)').matches ? 12 : 6
      // The removed parts come first: the same slope may have been skied again. Another tap goes on to the one below.
      const under = q.removed && map.getLayer('studio-removed')
        ? map.queryRenderedFeatures([[x - reach, y - reach], [x + reach, y + reach]], {layers: ['studio-removed']}) : []
      if (under.length > 0) {
        const part = pickAt(tapOrder(under.map(f => f.properties as {i: number; why: string})), lastRemoved.current, x, y)
        lastRemoved.current = {x, y, index: part.index}
        q.onRemoved?.(Number(part.ids[part.index]))
        return
      }
      if (q.edit && map.getLayer('studio-focus-line')
        && map.queryRenderedFeatures([[x - reach, y - reach], [x + reach, y + reach]], {layers: ['studio-focus-line']}).length > 0) {
        q.onPoint([e.lngLat.lng, e.lngLat.lat])
        return
      }
      if (!q.pick) {
        const seg = map.getLayer('segments-hit') ? pickSegment(map.queryRenderedFeatures(e.point, {layers: ['segments-hit']})) : null
        if (seg !== null) q.onSegment(seg)
        return
      }
      const layers = ['studio-preview', 'descents-hit'].filter(id => map.getLayer(id))
      const found = map.queryRenderedFeatures([[x - 3, y - 3], [x + 3, y + 3]], {layers})
      const tracks = found.flatMap(f => { const id = featureTrackId(f.properties, q.trackOf); return id === null ? [] : [{id}] })
      const picked = pickAt(tracks, lastClick.current, x, y)
      lastClick.current = picked.ids.length ? {x, y, index: picked.index} : null
      q.onPick(picked.ids, picked.index)
    })
    return () => { map.remove(); mapRef.current = null }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map || [props.manifest, props.lang].every((v, i) => v === applied.current[i])) return
    applied.current = [props.manifest, props.lang]
    map.setStyle(studioStyle(props.manifest, props.lang, props.hiddenDescents, dataOf(props), props.hiddenSegments), {diff: true})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.manifest, props.lang])

  // The lit tracks: their published descents on the highlight layers, their edited lines thicker.
  const lit = useMemo(() => {
    const wanted = new Set(props.lit)
    const ids = wanted.size === 0 ? [] : [...props.trackOf].filter(([, track]) => wanted.has(track)).map(([d]) => d)
    return visibleHighlight(ids, props.hiddenDescents)
  }, [props.lit, props.trackOf, props.hiddenDescents])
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
    const on: ExpressionSpecification = ['in', ['get', 'id'], ['literal', props.lit]]
    map.setPaintProperty('studio-preview', 'line-width', ['case', on, 7, 3])
    map.setPaintProperty('studio-preview', 'line-color', ['case', on, '#ffb000', '#0d4fb0'])
  }, [props.lit])

  const sources: [typeof STUDIO_LAYERS[number], FeatureCollection][] = [
    ['studio-preview', props.preview], ['studio-hidden', shapes(props.hiddenShapes)],
    ['studio-edited', shapes(props.editedShapes)], ['studio-removed', props.removed ?? EMPTY], ['studio-focus', props.focus ?? EMPTY], ['studio-scrub', scrubPoint(props.scrub)]]
  useEffect(() => {
    const map = mapRef.current
    for (const [id, data] of sources) (map?.getSource(id) as GeoJSONSource | undefined)?.setData(data)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.preview, props.focus, props.hiddenShapes, props.editedShapes, props.scrub, props.removed])

  useEffect(() => {
    moved.current = false
    fitTo(0)
     
  }, [props.fit])
  useEffect(() => {
    if (!moved.current) fitTo(250)
     
  }, [props.refit])
  const fitTo = (duration: number) => {
    const map = mapRef.current, {fit, padding} = latest.current
    if (map && fit) map.fitBounds(fit, {padding: within(padding(), map.getContainer().clientWidth, map.getContainer().clientHeight), maxZoom: 16, duration})
  }

  return <div ref={container} className="absolute inset-0 [&_.maplibregl-ctrl-top-right]:top-2 md:[&_.maplibregl-ctrl-top-right]:max-w-[calc(100vw-416px)]" data-testid="studio-map"/>
}
