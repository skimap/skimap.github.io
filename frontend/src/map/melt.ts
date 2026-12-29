// One look of the map melts into another: a picture of the last one lies over the map and fades once the new one is drawn.
import type maplibregl from 'maplibre-gl'
import {FADE_MS} from '../ui/spring'
import {canGrow} from './growLine'

/** The new look is waited for this long at most, in ms. */
const WAIT_MS = 500
/** Once the map moves, the picture no longer fits it. */
const QUICK_MS = 100

const over = new WeakMap<maplibregl.Map, HTMLCanvasElement>()

/** To call before the change. */
export function melt(map: maplibregl.Map): void {
    if (!canGrow() || !map.isStyleLoaded() || map.isMoving()) return
    const gl = map.getCanvas(), canvas = document.createElement('canvas'), ctx = canvas.getContext('2d'), last = over.get(map)
    if (!ctx || !gl.width || typeof canvas.animate !== 'function') return
    canvas.width = gl.width
    canvas.height = gl.height
    map.redraw() // what it drew can only be read right after it
    ctx.drawImage(gl, 0, 0)
    if (last) {
        ctx.globalAlpha = Number(getComputedStyle(last).opacity)
        ctx.drawImage(last, 0, 0)
        last.remove()
    }
    canvas.setAttribute('aria-hidden', 'true')
    canvas.dataset.melt = ''
    Object.assign(canvas.style, {position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none'})
    gl.after(canvas)
    over.set(map, canvas)

    const began = performance.now()
    let fades = false
    const gone = () => {
        map.off('movestart', moved)
        canvas.remove()
        if (over.get(map) === canvas) over.delete(map)
    }
    const fade = (ms: number) => {
        fades = true
        canvas.animate([{opacity: getComputedStyle(canvas).opacity}, {opacity: 0}], {duration: ms, easing: 'ease-out', fill: 'forwards'}).onfinish = gone
    }
    const moved = () => fade(QUICK_MS)
    const wait = () => {
        if (fades) return
        if (!canvas.isConnected) { gone(); return } // another change came, or the map went
        if (map.loaded() || performance.now() - began > WAIT_MS) fade(FADE_MS); else requestAnimationFrame(wait)
    }
    map.on('movestart', moved)
    requestAnimationFrame(wait)
}
