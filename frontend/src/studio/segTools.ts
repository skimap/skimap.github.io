// The pure parts of the slope section panel: a section's state, the body of a decision, the shapes the
// map draws for sections changed since the build, and the edit form's values.
import type {MultiPolygon, Polygon} from 'geojson'
import {format, type StringKey} from '../i18n'
import type {DecideBody, DecisionRow, Level} from './api'
import type {StudioData, StudioSegment} from './data'
import {decisionFor, type SegTodoItem} from './segTodo'
import type {SegmentStats} from '../map/segments'
import {ofShownSections} from '../map/manifest'

/** The numbers of a section: the published ones, else the ones studio.json carries (hidden sections only). */
export function statsFor(published: Record<string, SegmentStats> | null, seg: string, entry: StudioSegment): SegmentStats | null {
  return published?.[seg] ?? entry.stats ?? null
}

export type SegState = 'none' | 'accepted' | 'hidden' | 'edited'

/** Hidden beats edited (a run, signed or grade set), which beats accepted. */
export function segState(d: DecisionRow | null): SegState {
  if (!d) return 'none'
  if (d.hide) return 'hidden'
  if (d.run != null || d.signed != null || d.grade != null) return 'edited'
  return d.accept ? 'accepted' : 'none'
}

/** The state line; an undecided section has none. */
export const STATE_TEXT = {
  accepted: 'studio.seg.state.accepted', hidden: 'studio.seg.state.hidden', edited: 'studio.seg.state.edited', none: null,
} as const satisfies Record<SegState, StringKey | null>

type Change = Partial<Pick<DecideBody, 'accept' | 'hide' | 'run' | 'signed' | 'grade'>>

/** The decision to send: the current verdict (with its id) with `change` merged in. Hiding clears accept and accepting clears hide. */
export function decideBody(seg: string, entry: StudioSegment, version: string, current: DecisionRow | null, change: Change): DecideBody {
  const merged = {
    accept: current?.accept ?? false, hide: current?.hide ?? false, run: current?.run ?? null,
    signed: current?.signed ?? null, grade: current?.grade ?? null, ...change,
  }
  if (change.accept === true) merged.hide = false
  if (change.hide === true) merged.accept = false
  return {...(current ? {id: current.id} : {}), shape: entry.shape, resort: entry.resort, seg, version, ...merged}
}

/** Takes the decision back: no verdict left, so the server stores it inactive. */
export const clearChange: Change = {accept: false, hide: false, run: null, signed: null, grade: null}

type Shape = Polygon | MultiPolygon

/** The ids of this map's sections hidden by a decision (ofShownSections), which it takes off at once. */
export function hiddenSections(decisions: DecisionRow[], version: string, path?: string): string[] {
  return [...new Set(decisions.flatMap(d =>
    d.active && d.hide && d.seg !== null && ofShownSections(d.version, version, path) ? [d.seg] : []))]
}

/** The sections to draw as hidden (hidden on this build, or by a decision since) and as edited (a run, signed or grade set). */
export function mapShapes(data: StudioData, decisions: DecisionRow[], version: string, path?: string):
  {hidden: Shape[]; edited: Shape[]} {
  // A section the build hid stays hidden unless its current decision is something other than a hide.
  const hidden: Shape[] = Object.entries(data.segments).filter(([seg, s]) => {
    if (!s.hidden) return false
    const current = decisionFor(seg, data, decisions, version, path)
    return current === null || (current.active && segState(current) === 'hidden')
  }).map(([, s]) => s.shape)
  const edited: Shape[] = []
  for (const d of decisions) {
    if (!d.active || !ofShownSections(d.version, version, path)) continue
    const state = segState(d)
    if (state === 'hidden') hidden.push(d.shape)
    else if (state === 'edited') edited.push(d.shape)
  }
  return {hidden, edited}
}

export const LEVEL_TEXT = ['group.blue', 'group.red', 'group.black'] as const satisfies readonly StringKey[]

/** A select value to a level: '' is none. */
export const levelOf = (value: string): Level | null => value === '' ? null : Number(value) as Level

/** The edit form's values as a decision change: an empty run name means no run and no colour. */
export function formChange(runName: string, colour: string, grade: string): Pick<DecideBody, 'run' | 'signed' | 'grade'> {
  const run = runName.trim() === '' ? null : runName.trim()
  return {run, signed: run === null ? null : levelOf(colour), grade: levelOf(grade)}
}

/** Which one of its run's sections each section is, for the runs that have several in the resort (in the order of
 *  their ids, so that the numbers stay the same from one look to the next). */
export function sectionParts(data: StudioData, published: Record<string, SegmentStats> | null, resort: string | null): Map<string, number> {
  const byRun = new Map<string, string[]>()
  for (const [seg, entry] of Object.entries(data.segments)) {
    const run = entry.resort === resort ? statsFor(published, seg, entry)?.run : null
    if (run) byRun.set(run, [...(byRun.get(run) ?? []), seg])
  }
  const out = new Map<string, number>()
  for (const segs of byRun.values()) {
    if (segs.length > 1) segs.sort((a, b) => a.localeCompare(b, 'en', {numeric: true})).forEach((seg, i) => out.set(seg, i + 1))
  }
  return out
}

/** "10. pálya, 3. szakasz": a section by its run, never by its raw id. */
export function sectionName(run: string | null | undefined, part: number | undefined, t: (k: StringKey) => string): string {
  if (!run) return t('studio.sec.unnamed')
  const name = /^\d+$/.test(run) ? format(t('studio.sec.number'), {run}) : /^\d+[a-z]{1,2}$/i.test(run) ? format(t('studio.sec.code'), {run}) : run
  return part === undefined ? name : format(t('studio.sec.part'), {name, n: part})
}

/** A section's state in the to-do list as words; the reason it waits. */
export const REASON_TEXT = {
  reported: 'studio.reason.reported', drift: 'studio.reason.drift', low: 'studio.reason.low',
} as const satisfies Record<SegTodoItem['reason'], StringKey>
