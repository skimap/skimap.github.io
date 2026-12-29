// The studio's file list, as pure logic: which rows a chip and a search keep, how they group by
// season and day, how clicks change the selection and which rows are drawn for a scroll position.
import type {Lang, StringKey} from '../i18n'
import {personLabel} from '../day/person'
import {formatDate} from '../map/descents'
import type {TrackRow} from './api'

/** A listing row. `reported` is set by the caller from the resort's open reports; `km` is the track's length when known. */
export type Row = TrackRow & {reported?: boolean; km?: number | null}
export type Filter = 'new' | 'reported' | 'warnings' | 'approved' | 'official' | 'all'
export const FILTERS: Filter[] = ['new', 'reported', 'warnings', 'approved', 'official', 'all']

/** The bin has its own view: no chip lists it. */
const live = (r: Row) => r.state !== 'bin'
const MATCH: Record<Filter, (r: Row) => boolean> = {
  new: r => live(r) && !r.checked,
  reported: r => live(r) && !!r.reported,
  warnings: r => live(r) && (r.warnings?.length ?? 0) > 0,
  approved: r => live(r) && r.checked,
  official: r => live(r) && !!r.official,
  all: live,
}

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** What a search looks at: the file name (or whose ski day it is) and the date. */
const haystack = (r: Row) => plain([r.label ?? r.id, r.skier ?? '', r.person?.name ?? '', r.person?.id ?? '', r.date ?? ''].join('\n'))

export function filterRows(rows: Row[], filter: Filter, query: string): Row[] {
  const q = plain(query.trim())
  return rows.filter(r => MATCH[filter](r) && (q === '' || haystack(r).includes(q)))
}

/** The selected ids that the chip and the search still show: a filter or search change prunes the selection to
 *  these, so an action never reaches a file the list hides. The same set comes back when nothing is pruned. */
export function pruneSelection(rows: Row[], selected: ReadonlySet<string>, filter: Filter, query: string): ReadonlySet<string> {
  const shown = new Set(filterRows(rows, filter, query).map(r => r.id))
  const kept = [...selected].filter(id => shown.has(id))
  return kept.length === selected.size ? selected : new Set(kept)
}

export function filterCounts(rows: Row[]): Record<Filter, number> {
  const counts = {} as Record<Filter, number>
  for (const f of FILTERS) counts[f] = rows.filter(MATCH[f]).length
  return counts
}

/** The files "Approve clean files" takes: still waiting (not binned, not approved), no warnings, no open report, not edited. */
export function cleanRows(rows: Row[]): Row[] {
  return rows.filter(r => live(r) && !r.checked && !r.reported && (r.warnings?.length ?? 0) === 0
    && (r.edits === null || r.edits === undefined || (r.edits.keep === null && r.edits.cuts.length === 0)))
}

/** The row after `current` in the visible order, or null at the end (or when `current` is not listed): the queue never wraps. */
export function nextAfter(order: string[], current: string | null): string | null {
  const at = current === null ? -1 : order.indexOf(current)
  return at < 0 ? null : order[at + 1] ?? null
}

// --- groups: season, then day ---

/** The winter a date belongs to, e.g. "2025/26" for 2026-01-05; July starts a new season. */
export function seasonOf(date: string | null): string | null {
  const m = date && /^(\d{4})-(\d{2})-\d{2}$/.exec(date)
  if (!m) return null
  const y = Number(m[1])
  const start = Number(m[2]) >= 7 ? y : y - 1
  return `${start}/${String(start + 1).slice(2)}`
}

export interface Group { key: string; label: string | null; season: string | null; rows: Row[]; collapsed: boolean }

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

/** One group per day, newest first; days with no date last. `label` is the ISO date (null: no date). */
export function groupRows(rows: Row[], collapsed: ReadonlySet<string> = new Set()): Group[] {
  const days = new Map<string, Row[]>()
  for (const r of rows) {
    const date = r.date && seasonOf(r.date) ? r.date : ''
    days.set(date, [...(days.get(date) ?? []), r])
  }
  return [...days.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : b.localeCompare(a)))
    .map(([date, list]) => ({
      key: `d:${date}`, label: date || null, season: seasonOf(date || null), rows: [...list].sort(byTime),
      collapsed: collapsed.has(`d:${date}`),
    }))
}

export type Item =
  | {kind: 'season'; key: string; season: string | null; count: number; collapsed: boolean}
  | {kind: 'day'; key: string; label: string | null; count: number; collapsed: boolean}
  | {kind: 'row'; key: string; row: Row}

/** The groups as one flat list of 32 px items (season header, day header, rows); collapsed parts leave out what is under them. */
export function flatten(groups: Group[], collapsed: ReadonlySet<string> = new Set()): Item[] {
  const out: Item[] = []
  let season: string | null | undefined
  let seasonCollapsed = false
  for (const g of groups) {
    if (g.season !== season) {
      season = g.season
      const key = `s:${season ?? ''}`
      seasonCollapsed = collapsed.has(key)
      const count = groups.filter(x => x.season === season).reduce((n, x) => n + x.rows.length, 0)
      out.push({kind: 'season', key, season, count, collapsed: seasonCollapsed})
    }
    if (seasonCollapsed) continue
    const dayCollapsed = g.collapsed || collapsed.has(g.key)
    out.push({kind: 'day', key: g.key, label: g.label, count: g.rows.length, collapsed: dayCollapsed})
    if (!dayCollapsed) for (const row of g.rows) out.push({kind: 'row', key: `row:${row.id}`, row})
  }
  return out
}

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
 *  `anchor` is where the next Shift+Arrow range starts: the clicked row, or the unchanged start of a shift-click's range. */
export function clickSelect(order: string[], current: string | null, target: string, prev: ReadonlySet<string>,
  mod: {shift: boolean; toggle: boolean}): {ids: Set<string>; current: string | null; anchor: string | null} {
  if (mod.shift && current !== null) {
    return {ids: selectRange(order, current, target, prev, mod.toggle ? 'add' : 'replace'), current, anchor: current}
  }
  if (mod.toggle || mod.shift) {
    const ids = selectRange(order, current, target, prev, 'toggle')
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

export const ROW_H = 32

/** The items to draw for a scroll position: [start, end) plus the heights of what is skipped above and below. */
export function windowRows(flat: readonly unknown[], scrollTop: number, viewportH: number, rowH = ROW_H, overscan = 10):
  {start: number; end: number; padTop: number; padBottom: number} {
  const n = flat.length
  const first = Math.floor(Math.max(0, scrollTop) / rowH)
  const start = Math.min(n, Math.max(0, first - overscan))
  const end = Math.min(n, Math.max(start, Math.ceil((Math.max(0, scrollTop) + viewportH) / rowH) + overscan))
  return {start, end, padTop: start * rowH, padBottom: (n - end) * rowH}
}
