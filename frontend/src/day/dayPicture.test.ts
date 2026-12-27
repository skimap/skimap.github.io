import {describe, expect, it} from 'vitest'
import {pictureCredits} from './areasPicture'
import {dayCrop, dayPictureName, dayPictureTexts, dayStats, type ShownDay} from './dayPicture'

const day: ShownDay = {id: 'a', added: '2026-12-20', date: '2026-02-14', resort: 'Val Gardena, Gröden, Gherdëina', km: 23.24}
const numbers = {descents: 11, totalDrop: 12669, steepest: 45}
const plain = (s: string) => s.replace(/\s/g, ' ')

describe('dayStats', () => {
  it('has the four numbers in both languages', () => {
    expect(dayStats(day, numbers, 'hu').map(s => plain(`${s.label}: ${s.value} ${s.unit}`))).toEqual(
      ['Lesiklás: 11 ', 'Lesiklott szint: 12 669 m', 'Lesiklott táv: 23,2 km', 'Legmeredekebb 200 m: 45 %'])
    expect(dayStats(day, numbers, 'en').map(s => plain(`${s.label}: ${s.value} ${s.unit}`))).toEqual(
      ['Descents: 11 ', 'Vertical skied: 12,669 m', 'Distance skied: 23.2 km', 'Steepest 200 m: 45 %'])
    expect(dayStats(day, {...numbers, descents: 1}, 'en')[0].label).toBe('Descent')
  })
})

describe('dayPictureTexts', () => {
  it('has the resort, the date, the numbers, the site and the sources of the map', () => {
    const x = dayPictureTexts(day, numbers, 'en')
    expect(x).toMatchObject({title: 'Val Gardena', date: '14 February 2026', site: 'siterkep.hu', credits: pictureCredits('en')})
    expect(x.stats.map(([v]) => v)).toEqual(['11', '12,669 m', '23.2 km', '45 %'])
  })
  it('never passes the day of adding off as the day of skiing', () => {
    const x = dayPictureTexts({...day, date: null, resort: null}, numbers, 'hu')
    expect(x.date).toBeNull()
    expect(x.title).toBe('Síelős napom')
    expect(JSON.stringify(x)).not.toContain('2026')
  })
  it('names the file after the day', () => {
    expect(dayPictureName(day)).toBe('siterkep-2026-02-14.png')
    expect(dayPictureName({...day, date: undefined})).toBe('siterkep-day.png')
  })
})

describe('dayCrop', () => {
  const inside = (c: {x: number; y: number; w: number; h: number}, t: [number, number][]) => t.every(([x, y]) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h)
  it('takes the whole width of a phone, with the track in it', () => {
    const t: [number, number][] = [[30, 120], [345, 340]], c = dayCrop(t, {w: 375, h: 812}, 3)!
    expect(c.w / c.h).toBeCloseTo(1.35)
    expect(inside(c, t)).toBe(true)
    expect(c.w).toBeLessThanOrEqual(375)
  })
  it('comes nearer on a laptop, but not so far that the map blurs', () => {
    const t: [number, number][] = [[500, 300], [700, 400]], view = {w: 1440, h: 900}
    expect(dayCrop(t, view, 1)!.w).toBe(720)
    expect(dayCrop(t, view, 2)!.w).toBe(360)
  })
  it('stays on the map at its edge', () => {
    expect(dayCrop([[2, 2], [100, 60]], {w: 375, h: 812}, 2)).toMatchObject({x: 0, y: 0})
  })
  it('has no picture of a track that is partly off the screen, or not there', () => {
    expect(dayCrop([[-5, 100], [200, 300]], {w: 375, h: 812}, 3)).toBeNull()
    expect(dayCrop([[100, 50], [200, 700]], {w: 375, h: 812}, 3)).toBeNull()
    expect(dayCrop([], {w: 375, h: 812}, 3)).toBeNull()
  })
})
