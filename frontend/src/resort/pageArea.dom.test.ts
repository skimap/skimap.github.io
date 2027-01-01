// @vitest-environment jsdom
import {afterEach, expect, it} from 'vitest'
import {pageArea, startAt} from './pageArea'
import {fitPadding} from './useResort'

const page = (content?: string) => {
    document.head.innerHTML = '<meta name="description" content="" />'
    if (content === undefined) return
    const meta = Object.assign(document.createElement('meta'), {name: 'skimap:area', content})
    document.head.append(meta)
}
afterEach(() => page())
const vogel = {id: 'v', name: 'Vogel', lat: 46.2, lon: 13.8, country: 'SI', slug: 'vogel', card: 'eeee'}

it('reads where the area of the page is', () => {
    page('{"box":[11.7,46.5,11.8,46.6]}')
    expect(pageArea('val-gardena')).toEqual({box: [11.7, 46.5, 11.8, 46.6]})
})
it('reads the row of an area that nobody has recorded, and starts at its middle', () => {
    page(JSON.stringify(vogel))
    expect(pageArea('vogel')).toEqual({box: [13.8, 46.2, 13.8, 46.2], row: vogel})
    expect(pageArea('kobla')).toBeNull() // the address asks for another one
})
it('finds none on the plain page, or where it cannot be read', () => {
    page()
    expect(pageArea('x')).toBeNull()
    for (const bad of ['', '{', 'null', '{}', '{"box":[11.7,46.5]}', '{"box":[11.7,46.5,null,46.6]}', '{"box":[11.7,95,11.8,96]}', '{"box":[11.8,46.5,11.7,46.6]}', JSON.stringify({...vogel, lat: 'x'})]) {
        page(bad)
        expect(pageArea('vogel'), bad).toBeNull()
    }
})
it('starts the map where the opened card would take it, so that it does not move again', () => {
    expect(startAt([11.7, 46.5, 11.8, 46.6], 375, 812, false)).toEqual({
        bounds: [[11.7, 46.5], [11.8, 46.6]], fitBoundsOptions: {padding: fitPadding(375, 812, false), maxZoom: 14.5}})
})
it('starts at the usual distance from an area of which only the middle is known', () => {
    expect(startAt([13.8, 46.2, 13.8, 46.2], 1280, 800, true)).toEqual({
        bounds: [[13.8, 46.2], [13.8, 46.2]], fitBoundsOptions: {padding: fitPadding(1280, 800, true), maxZoom: 13}})
})
