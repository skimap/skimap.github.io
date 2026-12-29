// The studio's file list, as pure logic: which files wait and which are done, which of the waiting ones need a look,
// how clicks change the selection and which rows are drawn for a scroll position.
import type {Lang, StringKey} from '../i18n'
import {personLabel} from '../day/person'
import {formatDate} from '../map/descents'
import type {TrackRow} from './api'

/** A listing row. `reported` is set by the caller from the resort's open reports; `km` is the track's length when known. */
export type Row = TrackRow & {reported?: boolean; km?: number | null}
export type Filter = 'todo' | 'done' | 'all'
export const FILTERS: Filter[] = ['todo', 'done', 'all']

/** The bin has its own view: no chip lists it. */
const live = (r: Row) => r.state !== 'bin'
/** Whether somebody still has to decide about a file: an open report always waits; without one, approving or hiding is a decision. */
export const waits = (r: Row) => !!r.reported || (!r.checked && !r.hidden)
const MATCH: Record<Filter, (r: Row) => boolean> = {
  todo: r => live(r) && waits(r),
  done: r => live(r) && !waits(r),
  all: live,
}
const isEdited = (r: Row) => !!r.edits && (r.edits.keep !== null || r.edits.cuts.length > 0)
/** Whether a waiting file has something to look at: a warning, an open report, or a trim nobody approved. */
export const needsLook = (r: Row): boolean => !!r.reported || (r.warnings?.length ?? 0) > 0 || isEdited(r)

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** What a search looks at: the file name (or whose ski day it is) and the date. */
const haystack = (r: Row) => plain([r.label ?? r.id, r.skier ?? '', r.person?.name ?? '', r.person?.id ?? '', r.date ?? ''].join('\n'))

const NONE: ReadonlySet<string> = new Set()
/** The files the chip and the search show. `keep`: the files being worked on, which stay when a change takes them out of the chip. */
export function filterRows(rows: Row[], filter: Filter, query: string, keep: ReadonlySet<string> = NONE): Row[] {
  const q = plain(query.trim())
  return rows.filter(r => (MATCH[filter](r) || (keep.has(r.id) && live(r))) && (q === '' || haystack(r).includes(q)))
}

/** The selected ids that the chip and the search still show: a filter or search change prunes the selection to
 *  these, so an action never reaches a file the list hides. The same set comes back when nothing is pruned. */
export function pruneSelection(rows: Row[], selected: ReadonlySet<string>, filter: Filter, query: string, keep: ReadonlySet<string> = NONE): ReadonlySet<string> {
  const shown = new Set(filterRows(rows, filter, query, keep).map(r => r.id))
  const kept = [...selected].filter(id => shown.has(id))
  return kept.length === selected.size ? selected : new Set(kept)
}

export function filterCounts(rows: Row[]): Record<Filter, number> {
  const counts = {} as Record<Filter, number>
  for (const f of FILTERS) counts[f] = rows.filter(MATCH[f]).length
  return counts
}

/** The files "Approve all" takes: waiting ones with nothing to look at. */
export const cleanRows = (rows: Row[]): Row[] => rows.filter(r => MATCH.todo(r) && !needsLook(r))

/** The row after `current` in the visible order, or null at the end (or when `current` is not listed): the queue never wraps. */
export function nextAfter(order: string[], current: string | null): string | null {
  const at = current === null ? -1 : order.indexOf(current)
  return at < 0 ? null : order[at + 1] ?? null
}

// --- groups ---

export interface Group { key: string; kind: 'look' | 'clean' | 'day'; label: string | null; rows: Row[] }

/** The last part of an archive file's path. */
export const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)
/** What a file is called everywhere in the studio: an archive file by its name, a ski day by its skier. */
export const trackName = (r: TrackRow, t: (k: StringKey) => string): string =>
  r.source === 'archive' ? baseName(r.label ?? r.id) : personLabel(r.person, t) ?? r.skier ?? t('studio.skiDay')
const RECENT_MS = 270 * 24 * 3600_000
/** A date in few letters: "dec. 27.", with the year when it is not from the last months. */
export function shortDate(date: string | null, lang: Lang, now = new Date()): string | null {
  if (formatDate(date, lang) === null) return null
  const d = new Date(`${date}T12:00:00`)
  const age = now.getTime() - d.getTime()
  return d.toLocaleDateString(lang === 'hu' ? 'hu-HU' : 'en-GB',
    {month: 'short', day: 'numeric', ...(age > RECENT_MS || age < -RECENT_MS ? {year: 'numeric'} : {})})
}
/** The time of day a ski day was added, "HH:MM", or '' when the row has none. */
export const timeOf = (r: Row): string => /T(\d\d:\d\d)/.exec(r.added ?? '')?.[1] ?? ''
const byTime = (a: Row, b: Row) => timeOf(a).localeCompare(timeOf(b)) || (a.label ?? a.id).localeCompare(b.label ?? b.id)

const dayOf = (r: Row) => r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : ''
/** Newest day first, files with no date last, and within a day by the time. */
const newestFirst = (a: Row, b: Row) => dayOf(b).localeCompare(dayOf(a)) || byTime(a, b)

/** The waiting files in two groups, what needs a look first; the other filters by day (`label` is the ISO date, null: no date). */
export function groupFiles(rows: Row[], filter: Filter): Group[] {
  const sorted = [...rows].sort(newestFirst)
  if (filter === 'todo') {
    const group = (kind: 'look' | 'clean', list: Row[]): Group[] => list.length > 0 ? [{key: kind, kind, label: null, rows: list}] : []
    return [...group('look', sorted.filter(needsLook)), ...group('clean', sorted.filter(r => !needsLook(r)))]
  }
  const out: Group[] = []
  for (const r of sorted) {
    const day = dayOf(r), last = out[out.length - 1]
    if (last && last.key === `d:${day}`) last.rows.push(r)
    else out.push({key: `d:${day}`, kind: 'day', label: day || null, rows: [r]})
  }
  return out
}

export type Item =
  | {kind: 'head'; key: string; group: Group}
  | {kind: 'row'; key: string; row: Row}

/** The groups as one flat list: a header, then its rows. */
export const flatten = (groups: Group[]): Item[] => groups.flatMap((group): Item[] =>
  [{kind: 'head', key: group.key, group}, ...group.rows.map((row): Item => ({kind: 'row', key: `row:${row.id}`, row}))])

/** The ids of the rows on screen, top to bottom: what a shift-click ranges over. */
export const visibleOrder = (flat: Item[]): string[] => flat.flatMap(i => i.kind === 'row' ? [i.row.id] : [])

// --- selection ---

export function selectRange(order: string[], anchor: string | null, target: string, prev: ReadonlySet<string>,
  mode: 'replace' | 'add' | 'toggle'): Set<string> {
  if (mode === 'toggle') {
    const next = new Set(prev)
    if (!next.delete(target)) next.add(target)
    return next
  }
  const a = anchor === null ? -1 : order.indexOf(anchor)
  const b = order.indexOf(target)
  const range = a < 0 || b < 0 ? [target] : order.slice(Math.min(a, b), Math.max(a, b) + 1)
  return new Set(mode === 'add' ? [...prev, ...range] : range)
}

/** What a click on a row does: plain replaces, shift ranges from the current row (with ctrl/cmd it adds), ctrl/cmd toggles.
 *  With nothing ticked yet, the open file (`current`) is ticked along with the one that is added to it.
 *  `anchor` is where the next Shift+Arrow range starts: the clicked row, or the unchanged start of a shift-click's range. */
export function clickSelect(order: string[], current: string | null, target: string, prev: ReadonlySet<string>,
  mod: {shift: boolean; toggle: boolean}): {ids: Set<string>; current: string | null; anchor: string | null} {
  if (mod.shift && current !== null) {
    return {ids: selectRange(order, current, target, prev, mod.toggle ? 'add' : 'replace'), current, anchor: current}
  }
  if (mod.toggle || mod.shift) {
    const open = prev.size === 0 && current !== null && current !== target && order.includes(current) ? new Set([current]) : prev
    const ids = selectRange(order, current, target, open, 'toggle')
    const next = ids.has(target) ? target : target === current ? null : current
    return {ids, current: next, anchor: next}
  }
  return {ids: new Set([target]), current: target, anchor: target}
}

/** Replace the selection with every filtered row (what "Select all N" does); the current row stays only if it is among them. */
export function selectAllFiltered(filtered: Row[], current: string | null): {ids: Set<string>; current: string | null} {
  const ids = new Set(filtered.map(r => r.id))
  return {ids, current: current !== null && ids.has(current) ? current : null}
}

/** An arrow key: the focus moves `step` rows in visible order. With `extend` the selection becomes the range from the
 *  fixed `anchor` to the new focus, so repeated Shift+Arrow keeps growing it; without, the new row alone is selected. */
export function moveSelection(order: string[], anchor: string | null, focus: string | null, step: number, extend: boolean):
  {ids: Set<string>; anchor: string; current: string} | null {
  if (order.length === 0) return null
  const at = focus === null ? -1 : order.indexOf(focus)
  const to = at < 0 ? order[step > 0 ? 0 : order.length - 1] : order[Math.min(order.length - 1, Math.max(0, at + step))]
  if (!extend) return {ids: new Set([to]), anchor: to, current: to}
  const from = anchor !== null && order.includes(anchor) ? anchor : at < 0 ? to : order[at]
  return {ids: selectRange(order, from, to, new Set(), 'replace'), anchor: from, current: to}
}

const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image'])
/** True when a key was typed into a field that takes text: list shortcuts must leave it alone. A checkbox or button is not one. */
export function isTypingTarget(el: {tagName?: string; type?: string; isContentEditable?: boolean} | null): boolean {
  if (!el) return false
  const tag = (el.tagName ?? '').toUpperCase()
  if (tag === 'INPUT') return !NON_TEXT_INPUTS.has((el.type ?? 'text').toLowerCase())
  return tag === 'TEXTAREA' || tag === 'SELECT' || !!el.isContentEditable
}

// --- windowing ---

/** Where each item starts, and the height of them all as the last number. */
export function offsetsOf(heights: readonly number[]): number[] {
  const out = [0]
  for (const h of heights) out.push(out[out.length - 1] + h)
  return out
}

/** The items to draw for a scroll position: [start, end) plus the heights of what is skipped above and below. */
export function windowRows(offsets: readonly number[], scrollTop: number, viewportH: number, overscan = 6):
  {start: number; end: number; padTop: number; padBottom: number} {
  const n = offsets.length - 1, top = Math.max(0, scrollTop)
  /** the first item that starts at or after y */
  const from = (y: number) => {
    let lo = 0, hi = n
    while (lo < hi) { const mid = (lo + hi) >> 1; if (offsets[mid] < y) lo = mid + 1; else hi = mid }
    return lo
  }
  const end = Math.min(n, from(top + viewportH) + overscan)
  const start = Math.min(end, Math.max(0, from(top) - 1 - overscan))
  return {start, end, padTop: offsets[start], padBottom: offsets[n] - offsets[end]}
}
