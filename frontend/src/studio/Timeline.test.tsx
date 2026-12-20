import {expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import {Timeline} from './Timeline'
import {jumps, type TrackPoint} from './timelineModel'

const M = 1 / 111195
const timed = (steps: number[]): TrackPoint[] => {
  let lat = 47, t = 1000
  return [[lat, 16, 1000, t], ...steps.map(m => [lat += m * M, 16, 1000, t += 1])]
}
const untimed = timed([10, 10, 10, 10]).map(p => [p[0], p[1], p[2], null])
const draft = {start: 0, end: 4, cutFrom: 2, cutTo: 2}
const render = (p: Partial<Parameters<typeof Timeline>[0]> = {}) => renderToStaticMarkup(
  <LangProvider><Timeline points={timed([10, 10, 300, 10])} jumpList={jumps(p.points ?? timed([10, 10, 300, 10]))} draft={draft} editable onDraft={() => {}} onScrub={() => {}} onCutJump={() => {}} {...p}/></LangProvider>)

it('shows a quiet placeholder and no lane when nothing is selected', () => {
  const h = render({points: []})
  expect(h).toContain('Pick a file')
  expect(h).not.toContain('data-jump')
  expect(h).not.toContain('data-handle')
})
it('draws one red marker per jump and no cut button until a jump is current', () => {
  const h = render()
  expect(h.match(/data-jump=/g)).toHaveLength(1)
  expect(h).not.toContain('Cut this jump')
})
it('offers "Cut this jump" for the current jump', () => {
  expect(render({jump: 0})).toContain('Cut this jump')
  expect(render({scrub: 3})).toContain('Cut this jump')   // the scrub line is on the jump's points
  const long = timed([...Array(40).fill(10), 300, 10])
  expect(render({points: long, scrub: 41})).toContain('Cut this jump')
  expect(render({points: long, scrub: 3})).not.toContain('Cut this jump')
})
it('draws what the saved edits take away, grey, and no marker for a jump that is gone', () => {
  const h = render({removed: [[0, 1], [3, 4]], jumpList: []})
  expect(h.match(/data-removed/g)).toHaveLength(2)
  expect(h).not.toContain('data-jump')
})
it('has trim handles at both ends, and the selected range only when there is one', () => {
  const h = render()
  expect(h.match(/data-handle="(start|end)"/g)).toHaveLength(2)
  expect(h).not.toContain('data-range')
  const r = render({draft: {...draft, cutFrom: 1, cutTo: 3}})
  expect(r).toContain('data-range')
  expect(r.match(/data-handle="cut(From|To)"/g)).toHaveLength(2)
})
it('shows the scrub line with its time label', () => {
  expect(render({scrub: 2})).toContain('0:02 · 36 km/h')
  expect(render()).not.toContain('km/h')
})
it('labels a track with no times', () => {
  expect(render({points: untimed})).toContain('no times')
  expect(render()).not.toContain('no times')
  expect(render({points: untimed}).match(/data-jump=/g)).toBeNull()
})
it('a file you cannot edit has no draggable handles', () => {
  expect(render({editable: false})).not.toContain('data-handle')
})
