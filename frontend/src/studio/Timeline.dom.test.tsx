// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {useState} from 'react'
import {afterEach, expect, it, vi} from 'vitest'
import {LangProvider, STRINGS} from '../i18n'
import {Timeline} from './Timeline'
import type {TrackPoint} from './timelineModel'
import type {Draft} from './trackTools'

const en = STRINGS.en
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const points: TrackPoint[] = Array.from({length: 101}, (_, i) => [47 - i * 1e-4, 16, 1000 - i * 3, i])

/** A lane 1010 px wide, so that a point is 10 px. */
function lane(p: Partial<Parameters<typeof Timeline>[0]> = {}) {
  vi.stubGlobal('navigator', {language: 'en'})
  const onEnd = vi.fn(), seen: Draft[] = []
  function Host() {
    const [draft, setDraft] = useState<Draft>({start: 0, end: 100, cutFrom: 50, cutTo: 50})
    return <Timeline points={points} jumpList={[]} draft={draft} editable onDraft={d => { seen.push(d); setDraft(d) }} onEnd={onEnd} onScrub={() => {}} {...p}/>
  }
  render(<LangProvider><Host/></LangProvider>)
  const el = screen.getByTestId('lane')
  ;(el.querySelector('[data-track]') as HTMLElement).getBoundingClientRect = () => ({left: 0, width: 1000, top: 0, height: 72, right: 1000, bottom: 72, x: 0, y: 0, toJSON: () => ''})
  const at = (type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel', x: number) => fireEvent[type](el, {clientX: x, pointerId: 1, button: 0})
  return {onEnd, seen, at, last: () => seen[seen.length - 1]}
}

it('an end that is dragged and let go is reported once, with where it ended', () => {
  const l = lane()
  l.at('pointerDown', 4); l.at('pointerMove', 120); l.at('pointerMove', 200)
  expect(l.onEnd).not.toHaveBeenCalled()
  l.at('pointerUp', 200)
  expect(l.onEnd).toHaveBeenCalledTimes(1)
  expect(l.onEnd.mock.calls[0][0]).toMatchObject({start: 20, end: 100})
})
it('a drag across the middle marks a part and saves nothing', () => {
  const l = lane()
  l.at('pointerDown', 400); l.at('pointerMove', 600); l.at('pointerUp', 600)
  expect(l.last()).toMatchObject({cutFrom: 40, cutTo: 60}); expect(l.onEnd).not.toHaveBeenCalled()
})
it('a tap changes nothing, on an end neither', () => {
  const l = lane()
  for (const x of [400, 0]) { l.at('pointerDown', x); l.at('pointerUp', x) }
  expect(l.seen).toEqual([]); expect(l.onEnd).not.toHaveBeenCalled()
})
it('an interrupted drag of an end puts it back', () => {
  const l = lane()
  l.at('pointerDown', 4); l.at('pointerMove', 200); l.at('pointerCancel', 200)
  expect(l.onEnd).not.toHaveBeenCalled(); expect(l.last()).toMatchObject({start: 0})
})
it('does nothing while a change is being saved or the file cannot be edited', () => {
  for (const p of [{busy: true}, {editable: false}]) {
    const l = lane(p)
    l.at('pointerDown', 4); l.at('pointerMove', 200); l.at('pointerUp', 200)
    expect(l.seen).toEqual([]); expect(l.onEnd).not.toHaveBeenCalled()
    cleanup()
  }
})
it('the ends move with the arrow keys and save when the key is let go', () => {
  const l = lane()
  const start = screen.getByRole('slider', {name: en['studio.trimStart']})
  fireEvent.keyDown(start, {key: 'ArrowRight'}); fireEvent.keyDown(start, {key: 'ArrowRight', shiftKey: true})
  expect(l.last().start).toBe(11); expect(l.onEnd).not.toHaveBeenCalled()
  fireEvent.keyUp(start, {key: 'ArrowRight'})
  expect(l.onEnd.mock.calls[0][0]).toMatchObject({start: 11})
})
