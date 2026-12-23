// The map can be turned (two fingers on a phone, right-drag or Ctrl-drag on a laptop), never tilted.
// The turn is not remembered and not in shared links.
import type maplibregl from 'maplibre-gl'

/** Map options: rotation is MapLibre's default, these take the tilt out of it. */
export const TURN_OPTIONS = {maxPitch: 0, pitchWithRotate: false, touchPitch: false}

/** More than half a degree off north, either way. */
export const turned = (bearing: number): boolean => Math.abs(bearing) > 0.5

/** For fitBounds, which turns the map back to north unless it is told the bearing. */
export const fitOptions = <T extends object>(map: Pick<maplibregl.Map, 'getBearing'>, options: T): T & {bearing: number} =>
    ({...options, bearing: map.getBearing()})

const toNorth = new WeakSet<maplibregl.Map>()

/** A tap on the compass is under way: the camera following the position has to head north too. */
export const turningNorth = (map: maplibregl.Map): boolean => toNorth.has(map)

/** Turns the map back to north. `geolocateSource` keeps the location control following. A position fix during
 * the turn moves the camera and cuts the ease short, so the wish is kept (turningNorth) until the map faces
 * north, or the person moves it. */
export function northUp(map: maplibregl.Map, reducedMotion: boolean) {
    const end = (e: {originalEvent?: unknown}) => {
        if (turned(map.getBearing()) && !e.originalEvent) return
        toNorth.delete(map)
        map.off('moveend', end)
        map.off('movestart', end)
    }
    toNorth.add(map)
    map.on('movestart', end)
    map.on('moveend', end)
    map.easeTo({bearing: 0, duration: reducedMotion ? 0 : 300}, {geolocateSource: true})
}
