import {expect, it} from 'vitest'
import {STRINGS, type StringKey} from '../i18n'
import type {RemovedPart} from './api'
import {partSize, removedLines, removedText, tapOrder} from './removedParts'

const en = (k: StringKey) => STRINGS.en[k]
const part = (p: Partial<RemovedPart> = {}): RemovedPart => ({span: [10, 90], why: 'slow', m: 1640, drop: 95, points: [[47, 13, 1500], [47.001, 13.002, 1405]], ...p})

it('draws every part as [lon, lat], with its place, its reason and whether it is chosen', () => {
  const f = removedLines([part(), part({why: 'lift'})], 1).features
  expect(f.map(x => x.properties)).toEqual([{i: 0, why: 'slow', chosen: false}, {i: 1, why: 'lift', chosen: true}])
  expect(f[0].geometry.coordinates).toEqual([[13, 47], [13.002, 47.001]])
})
it('goes through the parts under a tap with the lifts last', () => {
  expect(tapOrder([{i: 0, why: 'lift'}, {i: 4, why: 'flat'}, {i: 2, why: 'slow'}])).toEqual([{id: '2'}, {id: '4'}, {id: '0'}])
})
it('says how long a part is and how far it falls or climbs', () => {
  expect(partSize(part(), 'en', en)).toBe('1,640 m long, 95 m down')
  expect(partSize(part({drop: -210}), 'en', en)).toBe('1,640 m long, 210 m up')
  expect(partSize(part({drop: 0, m: 80}), 'en', en)).toBe('80 m long')
})
it('says how many there are, and that a private end was cut', () => {
  expect(removedText({removed: [], private: false}, en)).toBe(en('studio.removed.none'))
  expect(removedText({removed: [part(), part()], private: true}, en)).toBe(`2 removed parts. Tap one on the map. ${en('studio.removed.private')}`)
  expect(removedText(null, en)).toBe(en('studio.card.loading'))
})
