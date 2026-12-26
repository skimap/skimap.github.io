import {describe, expect, it} from 'vitest'
import {cardPlace, tourSteps} from './tour'

const ids = (p: Parameters<typeof tourSteps>[0]) => tourSteps(p).map(s => s.id)

describe('tourSteps', () => {
  it('goes from finding a ski area to adding a day', () => {
    expect(ids({routes: true, live: true, day: true})).toEqual(['search', 'colours', 'route', 'friends', 'offline', 'day'])
  })
  it('leaves out what the site does not have', () => {
    expect(ids({routes: false, live: false, day: false})).toEqual(['search', 'colours', 'offline'])
  })
})

describe('cardPlace', () => {
  const phone = {width: 375, height: 740}, laptop = {width: 1280, height: 800}, sideways = {width: 844, height: 390}
  const box = (left: number, top: number, width: number, height: number) => ({left, top, right: left + width, bottom: top + height})

  it('goes under the search and over the bottom bar', () => {
    const under = cardPlace(box(8, 8, 307, 54), phone)
    expect(under).toMatchObject({left: 12, width: 351, top: 78})
    const over = cardPlace(box(94, 684, 94, 56), phone)
    expect(over).toMatchObject({left: 12, width: 351, bottom: 72})
    expect(over.top).toBeUndefined()
  })
  it('stays on the screen under a button at its edge', () => {
    const p = cardPlace(box(1184, 12, 44, 44), laptop)
    expect(p.left + p.width).toBeLessThanOrEqual(1280 - 12)
  })
  it('goes over the open key where there is room, and beside it where there is not', () => {
    expect(cardPlace(box(8, 301, 498, 467), laptop)).toMatchObject({bottom: 515})
    expect(cardPlace(box(8, 160, 498, 600), {width: 1280, height: 792})).toMatchObject({left: 522})
  })
  it('keeps to the screen when nothing leaves enough room', () => {
    const p = cardPlace(box(8, 60, 498, 300), {width: 700, height: 390})
    expect(p).toMatchObject({bottom: 12, maxHeight: 366})
  })
  it('fits a phone held sideways', () => {
    for (const b of [box(8, 8, 300, 54), box(8, 314, 240, 44)]) expect(cardPlace(b, sideways).maxHeight).toBeGreaterThanOrEqual(200)
  })
  it('has a place without a target', () => {
    expect(cardPlace(null, phone)).toMatchObject({left: 12, bottom: 12})
    expect(cardPlace(null, laptop)).toMatchObject({left: 460})
  })
})
