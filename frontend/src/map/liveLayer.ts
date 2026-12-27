// Friends' live dots. The source is `live`; my own position is the blue dot the locate control draws.
import type maplibregl from 'maplibre-gl'
import type {GeoJSONSource} from 'maplibre-gl'
import type {Feature, FeatureCollection, Point} from 'geojson'
import type {Member} from '../live/client'
import {reducedMotion} from '../ui/motion'
import {ease} from './growLine'

export type Staleness = 'fresh' | 'old' | 'lost'

const FRESH_S = 120
const OLD_S = 300

/** A stable colour for an id: a hue from a hash of the id. */
export function memberColor(id: string): string {
    let h = 0
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
    return `hsl(${h % 360}, 70%, 45%)`
}

export function stalenessOf(age: number): Staleness {
    return age <= FRESH_S ? 'fresh' : age <= OLD_S ? 'old' : 'lost'
}

/**
 * One point per other member with a position. `name` is the member's text as sent, `label` what the map
 * writes: from two minutes on with the position's age under it (`ageText`), so that nobody takes it for where they are.
 * `elapsed` is how many seconds ago the list arrived: the ages in it are as of then.
 */
export function liveFeatures(members: Member[], myId: string, elapsed = 0, ageText: (age: number) => string = () => ''): FeatureCollection<Point> {
    const features: Feature<Point>[] = []
    for (const m of members) {
        if (m.id === myId || m.lat === null || m.lon === null) continue
        const age = m.age + elapsed, stale = stalenessOf(age), old = stale === 'fresh' ? '' : ageText(age)
        features.push({
            type: 'Feature',
            properties: {id: m.id, name: m.name, color: memberColor(m.id), stale, label: old ? `${m.name}\n${old}` : m.name},
            geometry: {type: 'Point', coordinates: [m.lon, m.lat]},
        })
    }
    return {type: 'FeatureCollection', features}
}

const EMPTY: FeatureCollection = {type: 'FeatureCollection', features: []}
/** Over five minutes old the dot is hollow. It never fades: a pale dot is lost in snow and sun when it matters most. */
const lost = (hollow: unknown, full: unknown) => ['match', ['get', 'stale'], 'lost', hollow, full] as unknown as maplibregl.ExpressionSpecification

function ensure(map: maplibregl.Map) {
    if (map.getSource('live')) return
    map.addSource('live', {type: 'geojson', data: EMPTY})
    map.addLayer({id: 'live-circle', type: 'circle', source: 'live', paint: {
        'circle-radius': lost(6, 7), 'circle-color': lost('#ffffff', ['get', 'color']),
        'circle-stroke-color': lost(['get', 'color'], '#ffffff'), 'circle-stroke-width': lost(4, 2),
    }})
    map.addLayer({id: 'live-label', type: 'symbol', source: 'live',
        layout: {'text-field': ['get', 'label'], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-anchor': 'top',
            'text-offset': [0, 0.9], 'text-max-width': 10, 'text-allow-overlap': true},
        paint: {'text-color': '#141a26', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6}})
}

const GLIDE_MS = 500
/** Farther than this (degrees of latitude, about 2 km) a dot is just at its new place: nobody skied there. */
const GLIDE_MAX = 0.02

type Places = Map<string, [number, number]>

const placesOf = (fc: FeatureCollection<Point>): Places =>
    new Map(fc.features.map(f => [f.properties!.id as string, f.geometry.coordinates as [number, number]]))

/** Where a dot glides from: its last drawn place, when it was drawn and that is near. */
function startOf(f: Feature<Point>, from: Places): [number, number] | null {
    const at = from.get(f.properties!.id as string)
    if (!at) return null
    const [lon, lat] = f.geometry.coordinates
    return Math.hypot((lon - at[0]) * Math.cos(lat * Math.PI / 180), lat - at[1]) <= GLIDE_MAX ? at : null
}

/** Somebody has a way to glide. */
export function moved(to: FeatureCollection<Point>, from: Places): boolean {
    return to.features.some(f => {
        const at = startOf(f, from)
        return at !== null && (at[0] !== f.geometry.coordinates[0] || at[1] !== f.geometry.coordinates[1])
    })
}

/** The members on their way from their last drawn places: `t` 0 is there, 1 is the new place. */
export function glide(to: FeatureCollection<Point>, from: Places, t: number): FeatureCollection<Point> {
    if (t >= 1) return to
    const k = ease(t)
    return {type: 'FeatureCollection', features: to.features.map(f => {
        const at = startOf(f, from)
        if (!at) return f
        const [lon, lat] = f.geometry.coordinates
        return {...f, geometry: {type: 'Point', coordinates: [at[0] + (lon - at[0]) * k, at[1] + (lat - at[1]) * k]}}
    })}
}

/** What is drawn now, and the frame that moves it on. */
const shown = new WeakMap<maplibregl.Map, {at: Places; frame: number | null}>()

/** Draws the other members; those who moved glide to their new place. An empty list clears them. Throws while the style
 *  is loading. */
export function setMembers(map: maplibregl.Map, members: Member[], myId: string, elapsed = 0, ageText?: (age: number) => string) {
    const data = liveFeatures(members, myId, elapsed, ageText)
    const now = shown.get(map) ?? {at: new Map(), frame: null}
    shown.set(map, now)
    if (now.frame !== null) { cancelAnimationFrame(now.frame); now.frame = null }
    if (!data.features.length && !map.getSource('live')) { now.at = new Map(); return }
    ensure(map)
    const draw = (fc: FeatureCollection<Point>) => {
        const src = map.getSource('live') as GeoJSONSource | undefined
        src?.setData(fc)
        now.at = placesOf(fc)
        return !!src
    }
    const from = now.at
    if (!moved(data, from) || reducedMotion() || typeof requestAnimationFrame !== 'function') { draw(data); return }
    let began: number | null = null
    const step = (time: number) => {
        began ??= time
        const t = (time - began) / GLIDE_MS
        now.frame = draw(glide(data, from, t)) && t < 1 ? requestAnimationFrame(step) : null
    }
    now.frame = requestAnimationFrame(step)
}
