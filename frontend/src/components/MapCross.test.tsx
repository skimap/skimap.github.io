import {expect, it} from 'vitest'
import {placeUnder} from './MapCross'

it('is the place under the middle of the mark, wherever the map begins on the page', () => {
    const box = (left: number, top: number, width: number, height: number) => ({getBoundingClientRect: () => ({left, top, width, height}) as DOMRect})
    const map = {getContainer: () => box(10, 20, 400, 600) as HTMLElement, unproject: ([x, y]: [number, number]) => ({lng: x, lat: y})}
    expect(placeUnder(map, box(200, 300, 40, 40))).toEqual([300, 210])
    expect(placeUnder(map, null)).toBeNull()
    expect(placeUnder(null, box(0, 0, 1, 1))).toBeNull()
})
