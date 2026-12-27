import type {CSSProperties, Ref} from 'react'
import {CROSS} from '../map/routeLayer'
import type {LatLon} from '../route/graph'

interface Boxed { getBoundingClientRect(): DOMRect }
interface Placed { getContainer(): Boxed; unproject(p: [number, number]): {lng: number; lat: number} }

/** The place on the ground under the middle of the mark: "Middle of the map" takes what the mark shows. */
export function placeUnder(map: Placed | null, mark: Boxed | null): LatLon | null {
    if (!map || !mark) return null
    const m = map.getContainer().getBoundingClientRect(), b = mark.getBoundingClientRect()
    const {lng, lat} = map.unproject([b.left + b.width / 2 - m.left, b.top + b.height / 2 - m.top])
    return [lat, lng]
}

/** A cross in the middle of the part of the map that is free, while a place is chosen. `inset`: what panels cover, in px. */
export default function MapCross({inset, markRef}: {inset: {top?: number; bottom?: number; left?: number}; markRef: Ref<HTMLDivElement>}) {
    const style: CSSProperties = {top: inset.top ?? 0, bottom: inset.bottom ?? 0, left: inset.left ?? 0, right: 0}
    return (
        <div aria-hidden="true" data-testid="map-cross" className="absolute z-[1050] pointer-events-none grid place-items-center" style={style}>
            <div ref={markRef} className="w-11 h-11">
                {/* white under the dark lines, so that it shows on snow, forest and every slope colour */}
                <svg viewBox="0 0 44 44" className="w-full h-full block" fill="none" strokeLinecap="round">
                    {CROSS.map(l => (
                        <path key={l.stroke} d="M22 5v11M22 28v11M5 22h11M28 22h11M22 22h.01" stroke={l.stroke} strokeWidth={l.width}/>
                    ))}
                </svg>
            </div>
        </div>
    )
}
