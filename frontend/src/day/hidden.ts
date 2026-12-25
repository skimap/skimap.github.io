// What was hidden since the map was built: the server lists the descents' files and, per map version, the
// slope section ids; the map filters them out.
import {useCallback, useEffect, useMemo, useState, useSyncExternalStore} from 'react'
import type {DescentStats} from '../map/descents'
import {ofShownSections} from '../map/manifest'
import {foreignSections, subscribeForeign} from '../offline/foreign'
import {dayEnabled, hiddenFiles} from './client'

export const REFRESH_MS = 10 * 60 * 1000

/** Maps "day-abc-1" to the ids of the records whose file is "day-abc-1.gpx". */
export function hiddenDescentIds(files: string[], stats: DescentStats[]): number[] {
  const hidden = new Set(files.map(f => `${f}.gpx`))
  const ids: number[] = []
  for (const s of stats) if (hidden.has(s.file)) ids.push(s.id)
  return ids
}

/** What the server lists a name as: the first 16 hex digits of its SHA-256. */
export async function hiddenKey(name: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(name)))
  return [...hash.subarray(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** The names among `stats` that the hidden list means: it holds hashes, or plain names from an older server. */
export async function hiddenNames(list: Hidden, stats: DescentStats[]): Promise<string[]> {
  if (!list.hashed || !list.items.length) return list.items
  const wanted = new Set(list.items)
  const names = stats.map(s => s.file.replace(/\.gpx$/, ''))
  const keys = await Promise.all(names.map(hiddenKey))
  return names.filter((_, i) => wanted.has(keys[i]))
}
export interface Hidden { hashed: boolean; items: string[] }

/** The hidden section ids of the sections shown (ofShownSections: the map version, and the earlier ones
 *  back to the one that cut the sections at `path`, manifest.segments). None for any other shape of answer,
 *  and none once `foreign` tiles of another version are on the map (offline/foreign.ts). */
export function hiddenSegmentIds(segments: unknown, version: string, foreign = false, path?: string): string[] {
  if (foreign || typeof segments !== 'object' || segments === null) return []
  const found = Object.entries(segments).flatMap(([made, ids]: [string, unknown]) =>
    ofShownSections(made, version, path) && Array.isArray(ids) ? ids.filter((s): s is string => typeof s === 'string') : [])
  return [...new Set(found)]
}

/** Whether the open section card is of a section that is hidden now, so it closes. */
export const cardHidden = (segment: string | null, hidden: string[]): boolean =>
  segment !== null && hidden.includes(segment)

/** Fetches the hidden list now and every REFRESH_MS; does nothing when the day server is off. */
export function watchHidden(onHidden: (list: Hidden, segments: unknown) => void,
  enabled = dayEnabled()): () => void {
  if (!enabled) return () => {}
  let live = true
  const load = async () => {
    const r = await hiddenFiles()
    if (!live || !r.ok) return
    const hashed = Array.isArray(r.data?.keys)
    const items: unknown = hashed ? r.data.keys : r.data?.files
    if (Array.isArray(items)) onHidden({hashed, items: items.filter(f => typeof f === 'string')}, r.data.segments)
  }
  void load()
  const timer = setInterval(load, REFRESH_MS)
  return () => { live = false; clearInterval(timer) }
}

const NONE: number[] = []
const NOTHING: Hidden = {hashed: false, items: []}

/** Ids of the hidden descents among `stats` (empty while unknown) with a way to add one at once, and the
 *  hidden section ids of the map shown (its version, and manifest.segments). */
export function useHiddenSet(stats: DescentStats[] | null, version = '', path?: string):
  {ids: number[]; segments: string[]; add: (file: string) => void} {
  const [list, setList] = useState<Hidden>(NOTHING)
  const [polled, setPolled] = useState<string[]>([])
  const [sections, setSections] = useState<unknown>(undefined)
  const [added, setAdded] = useState<string[]>([])
  useEffect(() => watchHidden((next, segments) => { setList(next); setSections(segments) }), [])
  useEffect(() => {
    if (!stats) return
    let live = true
    void hiddenNames(list, stats).then(names => { if (live) setPolled(names) }, () => {})
    return () => { live = false }
  }, [list, stats])
  // Keyed by its text, so a poll with the same answer keeps the same array and the map's filters stand.
  const foreign = useSyncExternalStore(subscribeForeign, foreignSections)
  const key = JSON.stringify(hiddenSegmentIds(sections, version, foreign, path))
  const segments = useMemo(() => JSON.parse(key) as string[], [key])
  const add = useCallback((file: string) => setAdded(a => a.includes(file) ? a : [...a, file]), [])
  const [ids, setIds] = useState<number[]>(NONE)
  useEffect(() => {
    const files = added.length ? [...new Set([...polled, ...added])] : polled
    const next = stats && files.length ? hiddenDescentIds(files, stats) : NONE
    setIds(prev => prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next)
  }, [polled, added, stats])
  return {ids, segments, add}
}

/** Ids of the hidden descents among `stats` (empty while unknown). */
export const useHiddenDescents = (stats: DescentStats[] | null): number[] => useHiddenSet(stats).ids
