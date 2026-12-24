import {describe, expect, it} from 'vitest'
import type {Pt} from './clean'
import {PISTE_LEGEND, RISE_COLOR} from '../legend'
import {steepRuns} from './steepness'

const COLOURS = PISTE_LEGEND.flatMap(g => g.items.map(i => i.color))
/** Points every 10 m due south, with the drop (%) given for each stretch of [metres, %]. */
function run(...stretches: [number, number][]): Pt[] {
  let lat = 47, ele = 2000, t = 0
  const out: Pt[] = [[lat, 13, ele, t]]
  for (const [m, pct] of stretches) for (let d = 0; d < m; d += 10) {
    lat -= 10 / 111194.93; ele -= pct / 10; t += 1
    out.push([lat, 13, ele, t])
  }
  return out
}
const colours = (pts: Pt[]) => steepRuns(pts).map(r => r.color)

describe('the steepness of a recorded run', () => {
  it('gives an even slope one colour, the one of the legend', () => {
    expect([5, 14, 22, 27, 33, 37, 45, 60].map(pct => colours(run([300, pct])))).toEqual(COLOURS.map(c => [c]))
  })
  it('changes the colour where the slope changes, and leaves no gap there', () => {
    const pts = run([300, 14], [300, 33])
    const runs = steepRuns(pts)
    expect(runs[0].color).toBe(COLOURS[1])
    expect(runs[runs.length - 1].color).toBe(COLOURS[4])
    for (let i = 1; i < runs.length; i++) expect(runs[i].coords[0]).toEqual(runs[i - 1].coords[runs[i - 1].coords.length - 1])
    expect(runs[0].coords[0]).toEqual([13, 47])
    expect(runs.reduce((n, r) => n + r.coords.length - 1, 0)).toBe(pts.length - 1)
  })
  it('paints no stretch shorter than 40 m', () => {
    expect(colours(run([300, 22], [30, 30], [300, 22]))).toEqual([COLOURS[2]])
  })
  it('shows a climb inside the run in the grey of the map', () => {
    expect(colours(run([300, 14], [200, -8], [300, 14]))).toEqual([COLOURS[1], RISE_COLOR, COLOURS[1]])
  })
  it('does not paint a jump of the height as a wall', () => {
    const pts = run([600, 14])
    expect(colours(pts.map((p, i): Pt => i < 30 ? p : [p[0], p[1], p[2] - 200, p[3]]))).toEqual([COLOURS[1]])
  })
  it('has nothing to paint for less than two points', () => {
    expect(steepRuns([])).toEqual([])
    expect(steepRuns(run().slice(0, 1))).toEqual([])
  })
  it('still draws a run whose heights are missing', () => {
    const pts = run([100, 20]).map(p => [p[0], p[1]] as unknown as Pt)
    expect(steepRuns(pts)[0].coords).toHaveLength(11)
  })
})
