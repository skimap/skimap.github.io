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
const points = timed([10, 10, 300, 10])
const draft = {start: 0, end: 4, cutFrom: 2, cutTo: 2}
const render = (p: Partial<Parameters<typeof Timeline>[0]> = {}) => renderToStaticMarkup(
  <LangProvider><Timeline points={points} jumpList={jumps(points)} draft={draft} editable onDraft={() => {}} onEnd={() => {}} onScrub={() => {}} {...p}/></LangProvider>)

it('draws an empty lane while the points are on their way', () => {
  const h = render({points: []})
  expect(h).toContain('data-track'); expect(h).not.toContain('data-handle')
})
it('draws one mark per jump', () => {
  expect(render().match(/data-jump=/g)).toHaveLength(1)
  expect(render({jumpList: []})).not.toContain('data-jump')
})
it('has handles at both ends, and the marked part only when there is one', () => {
  const h = render()
  expect(h.match(/data-handle="(start|end)"/g)).toHaveLength(2)
  expect(h).not.toContain('data-range')
  const r = render({draft: {...draft, cutFrom: 1, cutTo: 3}})
  expect(r).toContain('data-range')
  expect(r.match(/data-handle="cut(From|To)"/g)).toHaveLength(2)
})
it('shows the scrub line, and no handles on a file that cannot be edited', () => {
  expect(render({scrub: 2})).toContain('data-scrub'); expect(render()).not.toContain('data-scrub')
  expect(render({editable: false})).not.toContain('data-handle')
})
