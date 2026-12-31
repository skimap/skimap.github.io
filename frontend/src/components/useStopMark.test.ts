import {expect, it} from 'vitest'
import {markOffset} from './useStopMark'

const phone = {w: 375, h: 740}, card = {left: 0, top: 300, width: 375}
it('leaves the map alone when the mark is seen above the card', () => {
    expect(markOffset({x: 180, y: 200}, phone, card, 0)).toBeNull()
    expect(markOffset({x: 180, y: 600}, phone, null, 0)).toBeNull()
})
it.each([[180, 290], [180, 500], [180, 70], [10, 200], [370, 200], [-900, 4000]])('brings a mark at %i, %i to the middle of what is free above the card', (x, y) => {
    const [dx, dy] = markOffset({x, y}, phone, card, 0)!
    expect([phone.w / 2 + dx, phone.h / 2 + dy]).toEqual([187.5, 195])
})
it('keeps clear of a message at the top, and of a card beside the map', () => {
    expect(markOffset({x: 180, y: 130}, phone, card, 110)).not.toBeNull()
    const wide = {w: 1280, h: 800}, side = {left: 900, top: 90, width: 364}
    expect(markOffset({x: 700, y: 700}, wide, side, 0)).toBeNull()
    expect(640 + markOffset({x: 1000, y: 700}, wide, side, 0)![0]).toBe(450)
})
